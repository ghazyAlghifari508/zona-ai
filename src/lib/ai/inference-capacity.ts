import { env } from '../env.server'
import {
  Capacity,
  capacityError,
  runCapacityStream,
} from '../security/concurrency'

const inference = new Capacity(env.INFERENCE_CONCURRENCY)

export function acquireInferenceCapacity(weight = 1) {
  return inference.acquire(weight)
}

export function withInferenceCapacity(
  request: Request,
  weight: number,
  run: (signal: AbortSignal) => Promise<Response>,
  options: { timeoutMs?: number } = {},
): Promise<Response> {
  const release = acquireInferenceCapacity(weight)
  if (!release) throw capacityError()
  return runCapacityStream(
    release,
    request.signal,
    options.timeoutMs ?? env.GENERATION_TIMEOUT_MS,
    run,
  )
}
