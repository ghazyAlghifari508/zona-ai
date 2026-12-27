import { ZonaApiError } from '../utils/errors'

export class Capacity {
  private used = 0

  constructor(private readonly limit: number) {}

  acquire(weight = 1): (() => void) | undefined {
    if (
      weight < 1 ||
      !Number.isSafeInteger(weight) ||
      this.used + weight > this.limit
    )
      return
    this.used += weight
    let released = false
    return () => {
      if (released) return
      released = true
      this.used -= weight
    }
  }
}

export function capacityError(): ZonaApiError {
  const error = new ZonaApiError(
    'Server sedang sibuk. Coba lagi sebentar.',
    'ERR-017',
    429,
    true,
  )
  error.retryAfterSeconds = 3
  return error
}

export async function runCapacityStream(
  release: () => void,
  requestSignal: AbortSignal,
  timeoutMs: number,
  run: (signal: AbortSignal) => Promise<Response>,
): Promise<Response> {
  const client = new AbortController()
  const deadline = new AbortController()
  const signal = AbortSignal.any([
    requestSignal,
    client.signal,
    deadline.signal,
  ])
  // A non-positive timeout disables the hard body deadline; streams that own
  // their own idle/deadline enforcement still close and release capacity.
  const timeout =
    timeoutMs > 0
      ? setTimeout(
          () =>
            deadline.abort(
              new DOMException('Generation timed out', 'TimeoutError'),
            ),
          timeoutMs,
        )
      : undefined
  timeout?.unref?.()
  let finished = false
  function finish() {
    if (finished) return
    finished = true
    clearTimeout(timeout)
    signal.removeEventListener('abort', finish)
    release()
  }

  signal.addEventListener('abort', finish, { once: true })
  try {
    signal.throwIfAborted()
    const response = await run(signal)
    if (!response.body) {
      finish()
      return response
    }
    const reader = response.body.getReader()
    function abort() {
      finish()
      void reader.cancel(signal.reason).catch(() => {})
    }
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })

    let closed = false
    const body = new ReadableStream<Uint8Array>(
      {
        // Eagerly pump the generation stream so capacity is released when the
        // upstream generation ends, independent of downstream consumption.
        // Output is bounded by the model response; abort/timeout and cancel
        // stop the pump via `reader.cancel` in `abort`.
        async start(controller) {
          try {
            while (!closed) {
              const chunk = await reader.read()
              if (closed) return
              if (chunk.done) {
                closed = true
                try {
                  controller.close()
                } catch {}
                return
              }
              controller.enqueue(chunk.value)
            }
          } catch (error) {
            if (!closed) {
              closed = true
              try {
                controller.error(error)
              } catch {}
            }
          } finally {
            signal.removeEventListener('abort', abort)
            finish()
          }
        },
        cancel(reason) {
          closed = true
          client.abort(reason)
        },
      },
      { highWaterMark: 2 },
    )
    return new Response(body, response)
  } catch (error) {
    finish()
    throw error
  }
}
