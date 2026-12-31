import {
  DOCUMENT_GENERATION_CONCURRENCY,
  DOCUMENT_GENERATION_TIMEOUT_MS,
} from './limits'

let activeCount = 0
const waitQueue: Array<() => void> = []

export class DocumentCapacityError extends Error {
  constructor(
    message = 'Document generator is busy. Please try again shortly.',
  ) {
    super(message)
    this.name = 'DocumentCapacityError'
  }
}

export async function withDocumentGenerationCapacity<T>(
  task: (signal: AbortSignal) => Promise<T>,
  options: {
    signal?: AbortSignal
    timeoutMs?: number
    maxConcurrency?: number
  } = {},
): Promise<T> {
  const maxConcurrency =
    options.maxConcurrency ?? DOCUMENT_GENERATION_CONCURRENCY
  const timeoutMs = options.timeoutMs ?? DOCUMENT_GENERATION_TIMEOUT_MS

  if (options.signal?.aborted) {
    throw options.signal.reason ?? new DOMException('Aborted', 'AbortError')
  }

  if (activeCount >= maxConcurrency) {
    if (waitQueue.length >= maxConcurrency * 4) {
      throw new DocumentCapacityError()
    }
    await new Promise<void>((resolve, reject) => {
      const entry = () => {
        options.signal?.removeEventListener('abort', onAbort)
        resolve()
      }
      const onAbort = () => {
        const idx = waitQueue.indexOf(entry)
        if (idx >= 0) waitQueue.splice(idx, 1)
        reject(
          options.signal?.reason ?? new DOMException('Aborted', 'AbortError'),
        )
      }
      options.signal?.addEventListener('abort', onAbort, { once: true })
      waitQueue.push(entry)
    })
  }

  activeCount += 1
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const combinedSignal = options.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal

  try {
    return await task(combinedSignal)
  } finally {
    activeCount -= 1
    const next = waitQueue.shift()
    if (next) next()
  }
}
