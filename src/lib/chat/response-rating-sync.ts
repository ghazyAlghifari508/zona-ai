import {
  isSameResponseRating,
  type ResponseRatingState,
} from './response-rating'

export type ResponseRatingSyncOptions = {
  send: (
    generationRunId: string,
    state: ResponseRatingState,
  ) => Promise<ResponseRatingState>
  apply: (generationRunId: string, state: ResponseRatingState) => void
  onFailure: (generationRunId: string) => void
  onPendingChange?: (generationRunIds: ReadonlySet<string>) => void
}

type PendingRating = {
  confirmed: ResponseRatingState
  desired: ResponseRatingState
}

export type ResponseRatingSync = {
  request: (
    generationRunId: string,
    next: ResponseRatingState,
    previous: ResponseRatingState,
  ) => void
  pendingStates: () => Array<{
    generationRunId: string
    state: ResponseRatingState
  }>
}

export function createResponseRatingSync(
  options: ResponseRatingSyncOptions,
): ResponseRatingSync {
  const pending = new Map<string, PendingRating>()

  function publishPending() {
    options.onPendingChange?.(new Set(pending.keys()))
  }

  async function drain(generationRunId: string) {
    for (;;) {
      const entry = pending.get(generationRunId)
      if (!entry) return
      const sent = entry.desired
      try {
        const saved = await options.send(generationRunId, sent)
        entry.confirmed = saved
        if (!isSameResponseRating(entry.desired, sent)) continue
        pending.delete(generationRunId)
        publishPending()
        options.apply(generationRunId, saved)
        return
      } catch {
        pending.delete(generationRunId)
        publishPending()
        options.apply(generationRunId, entry.confirmed)
        options.onFailure(generationRunId)
        return
      }
    }
  }

  return {
    request(generationRunId, next, previous) {
      const entry = pending.get(generationRunId)
      if (entry) {
        entry.desired = next
        options.apply(generationRunId, next)
        return
      }
      pending.set(generationRunId, { confirmed: previous, desired: next })
      publishPending()
      options.apply(generationRunId, next)
      void drain(generationRunId)
    },
    pendingStates() {
      return Array.from(pending, ([generationRunId, entry]) => ({
        generationRunId,
        state: entry.desired,
      }))
    },
  }
}
