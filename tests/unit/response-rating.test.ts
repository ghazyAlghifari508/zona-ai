/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import type { ChatMessage } from '../../src/components/chat/MessageList'
import {
  applyResponseRatingToMessages,
  findResponseRating,
} from '../../src/lib/chat/conversation-messages'
import {
  getNextResponseRating,
  NEUTRAL_RESPONSE_RATING,
  type ResponseRating,
  type ResponseRatingState,
  responseRatingInputSchema,
} from '../../src/lib/chat/response-rating'

const LIKED: ResponseRatingState = { rating: 'like', reason: null }
const DISLIKED: ResponseRatingState = { rating: 'dislike', reason: null }
const DISLIKED_INACCURATE: ResponseRatingState = {
  rating: 'dislike',
  reason: 'inaccurate',
}

const TURN_ONE_SINGLE_RUN = '10000000-0000-4000-8000-000000000001'
const TURN_TWO_MODEL_A_RUN = '10000000-0000-4000-8000-000000000002'
const TURN_TWO_MODEL_B_RUN = '10000000-0000-4000-8000-000000000003'
const TURN_THREE_MODEL_A_RUN = '10000000-0000-4000-8000-000000000004'
const CLIENT_TEMPORARY_ID = 'client-temporary-generation'

const transitions: Array<{
  name: string
  current: ResponseRatingState
  clicked: ResponseRating
  expected: ResponseRatingState
}> = [
  {
    name: 'neutral + like → like',
    current: NEUTRAL_RESPONSE_RATING,
    clicked: 'like',
    expected: LIKED,
  },
  {
    name: 'neutral + dislike → dislike',
    current: NEUTRAL_RESPONSE_RATING,
    clicked: 'dislike',
    expected: DISLIKED,
  },
  {
    name: 'like + like → neutral',
    current: LIKED,
    clicked: 'like',
    expected: NEUTRAL_RESPONSE_RATING,
  },
  {
    name: 'like + dislike → dislike',
    current: LIKED,
    clicked: 'dislike',
    expected: DISLIKED,
  },
  {
    name: 'dislike + dislike → neutral and drops the reason',
    current: DISLIKED_INACCURATE,
    clicked: 'dislike',
    expected: NEUTRAL_RESPONSE_RATING,
  },
  {
    name: 'dislike + like → like and drops the reason',
    current: DISLIKED_INACCURATE,
    clicked: 'like',
    expected: LIKED,
  },
]

describe('response rating transitions', () => {
  for (const { name, current, clicked, expected } of transitions) {
    it(name, () => {
      expect(getNextResponseRating(current, clicked)).toEqual(expected)
    })
  }
})

describe('response rating input contract', () => {
  const generationRunId = TURN_ONE_SINGLE_RUN

  it('accepts like, dislike and cancellation for a generation run', () => {
    expect(
      responseRatingInputSchema.safeParse({ generationRunId, rating: 'like' })
        .success,
    ).toBe(true)
    expect(
      responseRatingInputSchema.safeParse({
        generationRunId,
        rating: 'dislike',
      }).success,
    ).toBe(true)
    expect(
      responseRatingInputSchema.safeParse({ generationRunId, rating: null })
        .success,
    ).toBe(true)
  })

  it('accepts an approved dislike reason', () => {
    const result = responseRatingInputSchema.safeParse({
      generationRunId,
      rating: 'dislike',
      reason: 'incomplete',
    })
    expect(result.success).toBe(true)
  })

  it('rejects a reason attached to a like or a cancellation', () => {
    expect(
      responseRatingInputSchema.safeParse({
        generationRunId,
        rating: 'like',
        reason: 'inaccurate',
      }).success,
    ).toBe(false)
    expect(
      responseRatingInputSchema.safeParse({
        generationRunId,
        rating: null,
        reason: 'other',
      }).success,
    ).toBe(false)
  })

  it('rejects unknown rating values and dislike reasons', () => {
    expect(
      responseRatingInputSchema.safeParse({ generationRunId, rating: 'love' })
        .success,
    ).toBe(false)
    expect(
      responseRatingInputSchema.safeParse({
        generationRunId,
        rating: 'dislike',
        reason: 'rude',
      }).success,
    ).toBe(false)
  })

  it('rejects a generation identifier that is not a UUID', () => {
    expect(
      responseRatingInputSchema.safeParse({
        generationRunId: CLIENT_TEMPORARY_ID,
        rating: 'like',
      }).success,
    ).toBe(false)
  })
})

describe('response rating cache updates', () => {
  function buildConversation(): ChatMessage[] {
    return [
      { id: 'user-1', role: 'user', content: 'Pertanyaan pertama' },
      {
        id: 'assistant-1',
        role: 'assistant',
        content: 'Jawaban tunggal',
        generationRunId: TURN_ONE_SINGLE_RUN,
      },
      { id: 'user-2', role: 'user', content: 'Pertanyaan kedua' },
      {
        id: 'compare-2',
        role: 'assistant',
        content: '',
        compareGenerations: [
          {
            id: TURN_TWO_MODEL_A_RUN,
            serverGenerationId: TURN_TWO_MODEL_A_RUN,
            modelId: 'model-a',
            status: 'completed',
            content: 'Jawaban A',
          },
          {
            id: TURN_TWO_MODEL_B_RUN,
            serverGenerationId: TURN_TWO_MODEL_B_RUN,
            modelId: 'model-b',
            status: 'completed',
            content: 'Jawaban B',
          },
        ],
      },
      { id: 'user-3', role: 'user', content: 'Pertanyaan ketiga' },
      {
        id: 'compare-3',
        role: 'assistant',
        content: '',
        compareGenerations: [
          {
            id: TURN_THREE_MODEL_A_RUN,
            serverGenerationId: TURN_THREE_MODEL_A_RUN,
            modelId: 'model-a',
            status: 'completed',
            content: 'Jawaban A pada giliran ketiga',
          },
        ],
      },
    ]
  }

  function compareGenerationsOf(messages: ChatMessage[], messageId: string) {
    const message = messages.find((item) => item.id === messageId)
    return message?.compareGenerations ?? []
  }

  it('updates only the compare response that carries the server generation id', () => {
    const messages = buildConversation()

    const updated = applyResponseRatingToMessages(
      messages,
      TURN_THREE_MODEL_A_RUN,
      LIKED,
    )

    expect(findResponseRating(updated, TURN_THREE_MODEL_A_RUN)).toEqual(LIKED)
    expect(findResponseRating(updated, TURN_TWO_MODEL_A_RUN)).toEqual(
      NEUTRAL_RESPONSE_RATING,
    )
    expect(findResponseRating(updated, TURN_TWO_MODEL_B_RUN)).toEqual(
      NEUTRAL_RESPONSE_RATING,
    )
    expect(compareGenerationsOf(updated, 'compare-2')).toEqual(
      compareGenerationsOf(messages, 'compare-2'),
    )
  })

  it('updates a single-chat response by its generation run id', () => {
    const updated = applyResponseRatingToMessages(
      buildConversation(),
      TURN_ONE_SINGLE_RUN,
      DISLIKED_INACCURATE,
    )

    expect(updated.find((item) => item.id === 'assistant-1')).toMatchObject({
      responseRating: DISLIKED_INACCURATE,
    })
    expect(findResponseRating(updated, TURN_ONE_SINGLE_RUN)).toEqual(
      DISLIKED_INACCURATE,
    )
  })

  it('never matches a compare response by its temporary client id', () => {
    const messages: ChatMessage[] = [
      {
        id: 'compare-pending',
        role: 'assistant',
        content: '',
        compareGenerations: [
          {
            id: CLIENT_TEMPORARY_ID,
            modelId: 'model-a',
            status: 'streaming',
            content: 'Sedang berjalan',
          },
        ],
      },
    ]

    const updated = applyResponseRatingToMessages(
      messages,
      CLIENT_TEMPORARY_ID,
      LIKED,
    )

    expect(updated).toEqual(messages)
    expect(findResponseRating(updated, CLIENT_TEMPORARY_ID)).toEqual(
      NEUTRAL_RESPONSE_RATING,
    )
  })

  it('leaves the previous message list unchanged', () => {
    const messages = buildConversation()

    applyResponseRatingToMessages(messages, TURN_ONE_SINGLE_RUN, LIKED)

    expect(
      messages.find((item) => item.id === 'assistant-1'),
    ).not.toHaveProperty('responseRating')
  })

  it('reports neutral for responses without a stored rating or cache', () => {
    expect(findResponseRating(undefined, TURN_ONE_SINGLE_RUN)).toEqual(
      NEUTRAL_RESPONSE_RATING,
    )
    expect(
      findResponseRating(buildConversation(), TURN_TWO_MODEL_B_RUN),
    ).toEqual(NEUTRAL_RESPONSE_RATING)
  })
})
