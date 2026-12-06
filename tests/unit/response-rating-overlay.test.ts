/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../../src/components/chat/MessageList'
import {
  applyPendingResponseRatings,
  findResponseRating,
} from '../../src/lib/chat/conversation-messages'
import {
  NEUTRAL_RESPONSE_RATING,
  type ResponseRatingState,
} from '../../src/lib/chat/response-rating'

const SAVED_RUN = '60000000-0000-4000-8000-000000000001'
const IN_FLIGHT_RUN = '60000000-0000-4000-8000-000000000002'
const LIKED: ResponseRatingState = { rating: 'like', reason: null }

function staleSnapshot(): ChatMessage[] {
  return [
    {
      id: 'assistant-saved',
      role: 'assistant',
      content: 'Jawaban tersimpan',
      generationRunId: SAVED_RUN,
    },
    {
      id: 'assistant-in-flight',
      role: 'assistant',
      content: 'Jawaban yang sedang disimpan',
      generationRunId: IN_FLIGHT_RUN,
    },
  ]
}

describe('pending response rating overlay', () => {
  it('keeps an in-flight rating over a server snapshot that predates it', () => {
    const merged = applyPendingResponseRatings(staleSnapshot(), [
      { generationRunId: IN_FLIGHT_RUN, state: LIKED },
    ])

    expect(findResponseRating(merged, IN_FLIGHT_RUN)).toEqual(LIKED)
  })

  it('leaves responses without an in-flight rating as the server sent them', () => {
    const snapshot = staleSnapshot()

    const merged = applyPendingResponseRatings(snapshot, [
      { generationRunId: IN_FLIGHT_RUN, state: LIKED },
    ])

    expect(findResponseRating(merged, SAVED_RUN)).toEqual(
      NEUTRAL_RESPONSE_RATING,
    )
    expect(merged[0]).toBe(snapshot[0])
  })

  it('returns the snapshot unchanged when nothing is in flight', () => {
    const snapshot = staleSnapshot()

    expect(applyPendingResponseRatings(snapshot, [])).toBe(snapshot)
  })
})
