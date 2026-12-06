/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import {
  NEUTRAL_RESPONSE_RATING,
  type ResponseRatingState,
} from '../../src/lib/chat/response-rating'
import { createResponseRatingSync } from '../../src/lib/chat/response-rating-sync'

const GENERATION = '80000000-0000-4000-8000-000000000001'
const LIKED: ResponseRatingState = { rating: 'like', reason: null }

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('response rating pending events', () => {
  it('reports a generation as pending while its save is in flight', async () => {
    const reports: string[][] = []
    let finishSave: (state: ResponseRatingState) => void = () => {}
    const sync = createResponseRatingSync({
      send: () =>
        new Promise<ResponseRatingState>((resolve) => {
          finishSave = resolve
        }),
      apply: () => {},
      onFailure: () => {},
      onPendingChange: (ids) => reports.push([...ids]),
    })

    sync.request(GENERATION, LIKED, NEUTRAL_RESPONSE_RATING)
    expect(reports.at(-1)).toEqual([GENERATION])

    finishSave(LIKED)
    await settle()
    expect(reports.at(-1)).toEqual([])
  })

  it('clears the pending report when the save fails', async () => {
    const reports: string[][] = []
    const sync = createResponseRatingSync({
      send: () => Promise.reject(new Error('network down')),
      apply: () => {},
      onFailure: () => {},
      onPendingChange: (ids) => reports.push([...ids]),
    })

    sync.request(GENERATION, LIKED, NEUTRAL_RESPONSE_RATING)
    await settle()

    expect(reports.at(-1)).toEqual([])
  })

  it('does not report again while a newer click only changes the pending state', async () => {
    const reports: string[][] = []
    let finishSave: (state: ResponseRatingState) => void = () => {}
    const sync = createResponseRatingSync({
      send: () =>
        new Promise<ResponseRatingState>((resolve) => {
          finishSave = resolve
        }),
      apply: () => {},
      onFailure: () => {},
      onPendingChange: (ids) => reports.push([...ids]),
    })

    sync.request(GENERATION, LIKED, NEUTRAL_RESPONSE_RATING)
    sync.request(GENERATION, NEUTRAL_RESPONSE_RATING, LIKED)

    expect(reports).toEqual([[GENERATION]])
    finishSave(LIKED)
    await settle()
  })
})
