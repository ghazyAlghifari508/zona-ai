/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import {
  NEUTRAL_RESPONSE_RATING,
  type ResponseRatingState,
} from '../../src/lib/chat/response-rating'
import {
  createResponseRatingSync,
  type ResponseRatingSyncOptions,
} from '../../src/lib/chat/response-rating-sync'

const FIRST_RUN = '40000000-0000-4000-8000-000000000001'
const SECOND_RUN = '40000000-0000-4000-8000-000000000002'
const LIKED: ResponseRatingState = { rating: 'like', reason: null }
const DISLIKED: ResponseRatingState = { rating: 'dislike', reason: 'other' }

type Pending = {
  generationRunId: string
  state: ResponseRatingState
  resolve: (state: ResponseRatingState) => void
  reject: (error: Error) => void
}

function createHarness() {
  const sent: Pending[] = []
  const applied: Array<{
    generationRunId: string
    state: ResponseRatingState
  }> = []
  const onFailure = vi.fn<(generationRunId: string) => void>()
  const send: ResponseRatingSyncOptions['send'] = (generationRunId, state) =>
    new Promise<ResponseRatingState>((resolve, reject) => {
      sent.push({ generationRunId, state, resolve, reject })
    })
  const sync = createResponseRatingSync({
    send,
    apply: (generationRunId, state) => applied.push({ generationRunId, state }),
    onFailure,
  })
  return { sync, sent, applied, onFailure }
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('response rating sync', () => {
  it('applies the optimistic state at once and sends one request', () => {
    const { sync, sent, applied } = createHarness()

    sync.request(FIRST_RUN, LIKED, NEUTRAL_RESPONSE_RATING)

    expect(applied).toEqual([{ generationRunId: FIRST_RUN, state: LIKED }])
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ generationRunId: FIRST_RUN, state: LIKED })
  })

  it('reconciles the cache with the saved server state', async () => {
    const { sync, sent, applied } = createHarness()
    sync.request(FIRST_RUN, LIKED, NEUTRAL_RESPONSE_RATING)

    sent[0]?.resolve({ rating: 'like', reason: null })
    await settle()

    expect(applied.at(-1)).toEqual({ generationRunId: FIRST_RUN, state: LIKED })
    expect(sync.pendingStates()).toEqual([])
  })

  it('sends nothing extra when the latest click matches the request in flight', async () => {
    const { sync, sent } = createHarness()

    sync.request(FIRST_RUN, LIKED, NEUTRAL_RESPONSE_RATING)
    sync.request(FIRST_RUN, DISLIKED, LIKED)
    sync.request(FIRST_RUN, LIKED, DISLIKED)
    sent[0]?.resolve(LIKED)
    await settle()

    expect(sent).toHaveLength(1)
  })

  it('sends the latest pending click once the in-flight request settles', async () => {
    const { sync, sent, applied } = createHarness()
    sync.request(FIRST_RUN, LIKED, NEUTRAL_RESPONSE_RATING)
    sync.request(FIRST_RUN, DISLIKED, LIKED)

    sent[0]?.resolve(LIKED)
    await settle()

    expect(sent).toHaveLength(2)
    expect(sent[1]).toMatchObject({
      generationRunId: FIRST_RUN,
      state: DISLIKED,
    })
    sent[1]?.resolve(DISLIKED)
    await settle()
    expect(applied.at(-1)).toEqual({
      generationRunId: FIRST_RUN,
      state: DISLIKED,
    })
  })

  it('never lets an outdated response overwrite the newest click', async () => {
    const { sync, sent, applied } = createHarness()
    sync.request(FIRST_RUN, LIKED, NEUTRAL_RESPONSE_RATING)
    sync.request(FIRST_RUN, DISLIKED, LIKED)
    const appliedBeforeStaleResponse = applied.length

    sent[0]?.resolve(LIKED)
    await settle()

    expect(applied).toHaveLength(appliedBeforeStaleResponse)
    expect(sync.pendingStates()).toEqual([
      { generationRunId: FIRST_RUN, state: DISLIKED },
    ])
  })

  it('rolls back to the neutral state when the first request fails', async () => {
    const { sync, sent, applied, onFailure } = createHarness()
    sync.request(FIRST_RUN, LIKED, NEUTRAL_RESPONSE_RATING)

    sent[0]?.reject(new Error('network down'))
    await settle()

    expect(applied.at(-1)).toEqual({
      generationRunId: FIRST_RUN,
      state: NEUTRAL_RESPONSE_RATING,
    })
    expect(onFailure).toHaveBeenCalledWith(FIRST_RUN)
    expect(sync.pendingStates()).toEqual([])
  })

  it('rolls back to the last saved state when a later request fails', async () => {
    const { sync, sent, applied, onFailure } = createHarness()
    sync.request(FIRST_RUN, LIKED, NEUTRAL_RESPONSE_RATING)
    sent[0]?.resolve(LIKED)
    await settle()
    sync.request(FIRST_RUN, DISLIKED, LIKED)

    sent[1]?.reject(new Error('timeout'))
    await settle()

    expect(applied.at(-1)).toEqual({ generationRunId: FIRST_RUN, state: LIKED })
    expect(onFailure).toHaveBeenCalledTimes(1)
  })

  it('drops a queued click when the request before it fails', async () => {
    const { sync, sent, applied, onFailure } = createHarness()
    sync.request(FIRST_RUN, LIKED, NEUTRAL_RESPONSE_RATING)
    sync.request(FIRST_RUN, DISLIKED, LIKED)

    sent[0]?.reject(new Error('server error'))
    await settle()

    expect(sent).toHaveLength(1)
    expect(applied.at(-1)).toEqual({
      generationRunId: FIRST_RUN,
      state: NEUTRAL_RESPONSE_RATING,
    })
    expect(onFailure).toHaveBeenCalledWith(FIRST_RUN)
  })

  it('keeps generations independent of each other', async () => {
    const { sync, sent, applied } = createHarness()

    sync.request(FIRST_RUN, LIKED, NEUTRAL_RESPONSE_RATING)
    sync.request(SECOND_RUN, DISLIKED, NEUTRAL_RESPONSE_RATING)
    sent[1]?.resolve(DISLIKED)
    await settle()

    expect(sent).toHaveLength(2)
    expect(applied.at(-1)).toEqual({
      generationRunId: SECOND_RUN,
      state: DISLIKED,
    })
    expect(sync.pendingStates()).toEqual([
      { generationRunId: FIRST_RUN, state: LIKED },
    ])
  })

  it('reports in-flight desired states so a revalidation can keep them', () => {
    const { sync, sent } = createHarness()
    sync.request(FIRST_RUN, LIKED, NEUTRAL_RESPONSE_RATING)
    sync.request(SECOND_RUN, DISLIKED, NEUTRAL_RESPONSE_RATING)

    expect(sync.pendingStates()).toEqual([
      { generationRunId: FIRST_RUN, state: LIKED },
      { generationRunId: SECOND_RUN, state: DISLIKED },
    ])
    sent[0]?.resolve(LIKED)
    sent[1]?.resolve(DISLIKED)
  })
})
