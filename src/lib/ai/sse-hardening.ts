type TerminalPredicate = (event: unknown) => boolean

const TERMINAL_TYPES: Record<string, true> = {
  'generation-error': true,
  'generation-finish': true,
  error: true,
  finish: true,
  abort: true,
}

function isTerminalFrame(event: unknown): boolean {
  if (typeof event !== 'object' || event === null || !('type' in event)) {
    return false
  }
  const type = event.type
  return typeof type === 'string' && TERMINAL_TYPES[type] === true
}

function parseFrame(line: string): unknown {
  const trimmed = line.trim()
  if (!trimmed.startsWith('data:')) return null
  const payload = trimmed.slice(5).trim()
  if (!payload || payload === '[DONE]') return null
  try {
    return JSON.parse(payload)
  } catch {
    return null
  }
}

/**
 * Wraps an event-stream body so a mid-stream producer failure can never abort
 * the HTTP response.
 *
 * The upstream is forwarded chunk by chunk. If it throws before a terminal
 * frame was forwarded, one terminal frame is appended and the stream closes
 * normally; the error is never rethrown out of `start()`. Callers keep
 * ownership of run settlement and refunds, so the failure still reaches the
 * user as a terminal event.
 */
export function hardenSseBody({
  upstream,
  terminalEvent,
  isTerminal = isTerminalFrame,
}: {
  upstream: ReadableStream<Uint8Array>
  terminalEvent: unknown
  isTerminal?: TerminalPredicate
}): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  const reader = upstream.getReader()
  const decoder = new TextDecoder()
  let closed = false
  let sawTerminal = false
  let tail = ''

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (payload: unknown) => {
        if (closed) return
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(payload)}\n\n`),
          )
        } catch {
          closed = true
        }
      }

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

      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          trackTerminal(value)
          if (!closed) {
            try {
              controller.enqueue(value)
            } catch {
              closed = true
              break
            }
          }
        }
        if (!sawTerminal && !closed) send(terminalEvent)
      } catch {
        if (!sawTerminal && !closed) send(terminalEvent)
      } finally {
        if (!closed) {
          closed = true
          try {
            controller.close()
          } catch {}
        }
        try {
          await reader.cancel()
        } catch {}
      }
    },
    cancel(reason) {
      closed = true
      return reader.cancel(reason).catch(() => {})
    },
  })
}

/**
 * Applies the SSE hardening to event streams and the quiet close to plain text
 * streams, chosen from the response's own content type.
 */
export function hardenResponseBody(
  response: Response,
  terminalEvent: unknown,
): ReadableStream<Uint8Array> | null {
  const body = response.body
  if (!body) return null
  const contentType = response.headers.get('content-type') ?? ''
  return contentType.includes('text/event-stream')
    ? hardenSseBody({ upstream: body, terminalEvent })
    : hardenTextBody(body)
}

/**
 * Same protection for a plain text stream: a producer failure closes the body
 * cleanly so the client can surface its own "no answer" state instead of the
 * HTTP layer aborting the response.
 */
export function hardenTextBody(
  upstream: ReadableStream<Uint8Array>,
): ReadableStream<Uint8Array> {
  const reader = upstream.getReader()
  let closed = false
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (closed) break
          controller.enqueue(value)
        }
      } catch {
        // Swallow: the response stays open and completes normally.
      } finally {
        if (!closed) {
          closed = true
          try {
            controller.close()
          } catch {}
        }
        try {
          await reader.cancel()
        } catch {}
      }
    },
    cancel(reason) {
      closed = true
      return reader.cancel(reason).catch(() => {})
    },
  })
}
