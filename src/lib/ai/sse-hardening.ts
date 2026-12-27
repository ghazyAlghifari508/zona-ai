type TerminalPredicate = (event: unknown) => boolean

const TERMINAL_TYPES: Record<string, true> = {
  'generation-error': true,
  'generation-finish': true,
  error: true,
  finish: true,
  abort: true,
}

// Must stay well below Bun.serve's default 10s idleTimeout: at 10s the ping
// races the transport timeout and Bun can cut a stalled streaming response
// before the application idle deadline emits ERR-004.
export const SSE_HEARTBEAT_INTERVAL_MS = 3_000

const SSE_OPEN_FRAME = ': open\n\n'
const SSE_PING_FRAME = ': ping\n\n'
const sseEncoder = new TextEncoder()

/**
 * Returns the payload of an SSE `data:` line. Comments (`:`-prefixed) and any
 * other field lines yield null so clients can skip them without emitting
 * events.
 */
export function parseSseDataLine(line: string): string | null {
  const trimmed = line.trim()
  if (!trimmed || trimmed.startsWith(':')) return null
  if (!trimmed.startsWith('data:')) return null
  const payload = trimmed.slice(5).trim()
  if (!payload || payload === '[DONE]') return null
  return payload
}

function isTerminalFrame(event: unknown): boolean {
  if (typeof event !== 'object' || event === null || !('type' in event)) {
    return false
  }
  const type = event.type
  return typeof type === 'string' && TERMINAL_TYPES[type] === true
}

function parseFrame(line: string): unknown {
  const payload = parseSseDataLine(line)
  if (payload === null) return null
  try {
    return JSON.parse(payload)
  } catch {
    return null
  }
}

/**
 * Writes the opening SSE comment immediately so headers and the first bytes
 * reach the edge without waiting for the model, then emits `: ping` comments
 * while the generation is pending. Callers own the `closed` guard inside
 * `write` so a heartbeat firing after close is a no-op. The returned function
 * stops the heartbeat.
 */
export function startSseKeepalive({
  write,
  writeHeartbeat,
  heartbeatMs = SSE_HEARTBEAT_INTERVAL_MS,
}: {
  write: (chunk: Uint8Array) => void
  writeHeartbeat?: (chunk: Uint8Array) => void
  heartbeatMs?: number
}): () => void {
  write(sseEncoder.encode(SSE_OPEN_FRAME))
  if (!(heartbeatMs > 0)) return () => {}
  const ping = sseEncoder.encode(SSE_PING_FRAME)
  const timer = setInterval(() => {
    if (writeHeartbeat) {
      writeHeartbeat(ping)
      return
    }
    write(ping)
  }, heartbeatMs)
  timer.unref?.()
  return () => clearInterval(timer)
}

/**
 * Applies the anti-buffering headers required for chunked streaming responses
 * and makes sure the response is not sent with a fixed Content-Length.
 */
export function streamingResponseHeaders(
  headers: HeadersInit | undefined,
  isEventStream: boolean,
): Headers {
  const next = new Headers(headers)
  if (isEventStream) {
    next.set('Content-Type', 'text/event-stream; charset=utf-8')
  }
  next.set('Cache-Control', 'no-cache, no-transform')
  next.set('Connection', 'keep-alive')
  next.set('X-Accel-Buffering', 'no')
  next.delete('Content-Length')
  return next
}

/**
 * Wraps an event-stream body so a mid-stream producer failure can never abort
 * the HTTP response.
 *
 * The stream opens with an SSE comment synchronously and emits `: ping`
 * comments while the generation is pending. The upstream is forwarded chunk
 * by chunk; comments are only injected at frame boundaries so an incomplete
 * upstream line is never split. If it throws before a terminal frame was
 * forwarded, one terminal frame is appended and the stream closes normally;
 * the error is never rethrown out of `start()`. Callers keep ownership of run
 * settlement and refunds, so the failure still reaches the user as a terminal
 * event.
 */
export function hardenSseBody({
  upstream,
  terminalEvent,
  isTerminal = isTerminalFrame,
  heartbeatMs = SSE_HEARTBEAT_INTERVAL_MS,
  idleTimeoutMs = 0,
  timeoutEvent = terminalEvent,
  onIdleTimeout,
}: {
  upstream: ReadableStream<Uint8Array>
  terminalEvent: unknown
  isTerminal?: TerminalPredicate
  heartbeatMs?: number
  idleTimeoutMs?: number
  timeoutEvent?: unknown
  onIdleTimeout?: () => void | Promise<void>
}): ReadableStream<Uint8Array> {
  const reader = upstream.getReader()
  const decoder = new TextDecoder()
  let closed = false
  let sawTerminal = false
  let tail = ''
  // The opening comment ends on a frame boundary.
  let trailingNewlines = 2
  let pendingPing = false
  let stopKeepalive: (() => void) | null = null
  let idleTimer: ReturnType<typeof setTimeout> | undefined
  const { promise: idleDeadline, resolve: onIdleDeadline } =
    Promise.withResolvers<'idle'>()
  const armIdle = () => {
    if (!(idleTimeoutMs > 0)) return
    clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      idleTimer = undefined
      onIdleDeadline('idle')
    }, idleTimeoutMs)
    idleTimer.unref?.()
  }
  const disarmIdle = () => {
    clearTimeout(idleTimer)
    idleTimer = undefined
  }

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (chunk: Uint8Array) => {
        if (closed) return
        try {
          controller.enqueue(chunk)
        } catch {
          closed = true
        }
      }

      const send = (payload: unknown, ensureBoundary = false) => {
        let prefix = ''
        if (ensureBoundary && trailingNewlines < 2) {
          prefix = trailingNewlines === 1 ? '\n' : '\n\n'
        }
        write(
          sseEncoder.encode(`${prefix}data: ${JSON.stringify(payload)}\n\n`),
        )
      }

      const trackBoundary = (chunk: Uint8Array) => {
        for (const byte of chunk) {
          if (byte === 0x0a) trailingNewlines += 1
          else if (byte !== 0x0d) trailingNewlines = 0
        }
      }

      const queuePing = (ping: Uint8Array) => {
        if (closed) return
        if (trailingNewlines >= 2) {
          write(ping)
          return
        }
        pendingPing = true
      }

      stopKeepalive = startSseKeepalive({
        write,
        writeHeartbeat: queuePing,
        heartbeatMs,
      })

      const trackTerminal = (chunk: Uint8Array) => {
        tail += decoder.decode(chunk, { stream: true })
        const lines = tail.split('\n')
        tail = lines.pop() ?? ''
        for (const line of lines) {
          if (sawTerminal) break
          const event = parseFrame(line)
          if (event !== null && isTerminal(event)) sawTerminal = true
        }
      }

      let idleTimedOut = false
      try {
        armIdle()
        while (true) {
          const result =
            idleTimeoutMs > 0
              ? await Promise.race([reader.read(), idleDeadline])
              : await reader.read()
          if (result === 'idle') {
            idleTimedOut = true
            disarmIdle()
            if (!closed) {
              try {
                await onIdleTimeout?.()
              } catch {}
              if (!sawTerminal && !closed) send(timeoutEvent, true)
            }
            break
          }
          const { done, value } = result
          if (done) break
          armIdle()
          trackTerminal(value)
          if (!closed) {
            write(value)
            if (!closed) {
              trackBoundary(value)
              if (pendingPing && trailingNewlines >= 2) {
                pendingPing = false
                write(sseEncoder.encode(SSE_PING_FRAME))
              }
            }
          }
          if (closed) break
        }
        if (!idleTimedOut && !sawTerminal && !closed) {
          send(terminalEvent, true)
        }
      } catch {
        if (!idleTimedOut && !sawTerminal && !closed) {
          send(terminalEvent, true)
        }
      } finally {
        disarmIdle()
        stopKeepalive?.()
        stopKeepalive = null
        if (!closed) {
          closed = true
          try {
            controller.close()
          } catch {}
        }
        if (idleTimedOut) {
          // The provider may ignore cancellation; never hold the body open on it.
          void reader.cancel().catch(() => {})
        } else {
          try {
            await reader.cancel()
          } catch {}
        }
      }
    },
    cancel(reason) {
      closed = true
      disarmIdle()
      stopKeepalive?.()
      stopKeepalive = null
      return reader.cancel(reason).catch(() => {})
    },
  })
}

export type StreamHardeningOptions = {
  heartbeatMs?: number
  idleTimeoutMs?: number
  timeoutEvent?: unknown
  onIdleTimeout?: () => void | Promise<void>
}

/**
 * Applies the SSE hardening to event streams and the quiet close to plain text
 * streams, chosen from the response's own content type.
 */
export function hardenResponseBody(
  response: Response,
  terminalEvent: unknown,
  options: StreamHardeningOptions = {},
): ReadableStream<Uint8Array> | null {
  const body = response.body
  if (!body) return null
  const contentType = response.headers.get('content-type') ?? ''
  return contentType.includes('text/event-stream')
    ? hardenSseBody({ upstream: body, terminalEvent, ...options })
    : hardenTextBody(body, {
        idleTimeoutMs: options.idleTimeoutMs,
        timeoutEvent: options.timeoutEvent,
        onIdleTimeout: options.onIdleTimeout,
      })
}

/**
 * Rebuilds a streaming Response with a hardened body and anti-buffering
 * headers. Event streams also receive the immediate-flush opening comment and
 * keepalive pings.
 */
export function hardenStreamingResponse(
  response: Response,
  terminalEvent: unknown,
  options: StreamHardeningOptions = {},
): Response {
  const contentType = response.headers.get('content-type') ?? ''
  const isEventStream = contentType.includes('text/event-stream')
  const body = hardenResponseBody(response, terminalEvent, options)
  if (!body) return response
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers: streamingResponseHeaders(response.headers, isEventStream),
  })
}

/**
 * Same protection for a plain text stream: a producer failure closes the body
 * cleanly so the client can surface its own "no answer" state instead of the
 * HTTP layer aborting the response.
 */
export function hardenTextBody(
  upstream: ReadableStream<Uint8Array>,
  options: {
    idleTimeoutMs?: number
    timeoutEvent?: unknown
    onIdleTimeout?: () => void | Promise<void>
  } = {},
): ReadableStream<Uint8Array> {
  const { idleTimeoutMs = 0, timeoutEvent, onIdleTimeout } = options
  const reader = upstream.getReader()
  let closed = false
  let idleTimer: ReturnType<typeof setTimeout> | undefined
  const { promise: idleDeadline, resolve: onIdleDeadline } =
    Promise.withResolvers<'idle'>()
  const armIdle = () => {
    if (!(idleTimeoutMs > 0)) return
    clearTimeout(idleTimer)
    idleTimer = setTimeout(() => {
      idleTimer = undefined
      onIdleDeadline('idle')
    }, idleTimeoutMs)
    idleTimer.unref?.()
  }
  const disarmIdle = () => {
    clearTimeout(idleTimer)
    idleTimer = undefined
  }
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let idleTimedOut = false
      try {
        armIdle()
        while (true) {
          const result =
            idleTimeoutMs > 0
              ? await Promise.race([reader.read(), idleDeadline])
              : await reader.read()
          if (result === 'idle') {
            idleTimedOut = true
            disarmIdle()
            if (!closed) {
              try {
                await onIdleTimeout?.()
              } catch {}
              if (!closed && timeoutEvent !== undefined) {
                controller.enqueue(
                  sseEncoder.encode(
                    `data: ${JSON.stringify(timeoutEvent)}\n\n`,
                  ),
                )
              }
            }
            break
          }
          const { done, value } = result
          if (done) break
          if (closed) break
          armIdle()
          controller.enqueue(value)
        }
      } catch {
        // Swallow: the response stays open and completes normally.
      } finally {
        disarmIdle()
        if (!closed) {
          closed = true
          try {
            controller.close()
          } catch {}
        }
        if (idleTimedOut) {
          // The provider may ignore cancellation; never hold the body open on it.
          void reader.cancel().catch(() => {})
        } else {
          try {
            await reader.cancel()
          } catch {}
        }
      }
    },
    cancel(reason) {
      closed = true
      disarmIdle()
      return reader.cancel(reason).catch(() => {})
    },
  })
}
