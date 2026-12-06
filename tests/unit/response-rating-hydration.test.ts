/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { hydrateMessages } from '../../src/lib/utils/conversation-hydration'

const LIKED_RUN = '30000000-0000-4000-8000-000000000001'
const NEUTRAL_RUN = '30000000-0000-4000-8000-000000000002'
const TURN_ONE_MODEL_A_RUN = '30000000-0000-4000-8000-000000000003'
const TURN_ONE_MODEL_B_RUN = '30000000-0000-4000-8000-000000000004'
const TURN_TWO_MODEL_A_RUN = '30000000-0000-4000-8000-000000000005'

describe('persisted response ratings hydration', () => {
  it('restores a persisted like on a single-chat response', () => {
    const hydrated = hydrateMessages([
      {
        id: 'msg-user-1',
        role: 'user',
        content: 'Apa itu React?',
        generationRuns: [],
      },
      {
        id: 'msg-assistant-1',
        role: 'assistant',
        content: 'React adalah library JavaScript.',
        generationRuns: [
          {
            id: LIKED_RUN,
            modelId: 'gpt-test',
            routerModelId: 'test/router',
            status: 'completed',
            content: 'React adalah library JavaScript.',
            comparisonRunId: null,
            messageId: 'msg-assistant-1',
            rating: 'like',
            ratingReason: null,
          },
        ],
      },
    ])

    expect(hydrated[1]).toMatchObject({
      id: 'msg-assistant-1',
      generationRunId: LIKED_RUN,
      responseRating: { rating: 'like', reason: null },
    })
  })

  it('restores a dislike together with its persisted reason', () => {
    const hydrated = hydrateMessages([
      {
        id: 'msg-assistant-2',
        role: 'assistant',
        content: 'Jawaban yang kurang lengkap.',
        generationRuns: [
          {
            id: NEUTRAL_RUN,
            modelId: 'gpt-test',
            routerModelId: 'test/router',
            status: 'completed',
            content: 'Jawaban yang kurang lengkap.',
            comparisonRunId: null,
            messageId: 'msg-assistant-2',
            rating: 'dislike',
            ratingReason: 'incomplete',
          },
        ],
      },
    ])

    expect(hydrated[0].responseRating).toEqual({
      rating: 'dislike',
      reason: 'incomplete',
    })
  })

  it('leaves a response without a persisted rating unrated', () => {
    const hydrated = hydrateMessages([
      {
        id: 'msg-assistant-3',
        role: 'assistant',
        content: 'Belum pernah dinilai.',
        generationRuns: [
          {
            id: NEUTRAL_RUN,
            modelId: 'gpt-test',
            routerModelId: 'test/router',
            status: 'completed',
            content: 'Belum pernah dinilai.',
            comparisonRunId: null,
            messageId: 'msg-assistant-3',
            rating: null,
            ratingReason: null,
          },
        ],
      },
    ])

    expect(hydrated[0]).not.toHaveProperty('responseRating')
  })

  it('gives each compare response its own rating when one model answers in two turns', () => {
    const hydrated = hydrateMessages([
      {
        id: 'msg-user-turn-1',
        role: 'user',
        content: 'Pertanyaan pertama',
        generationRuns: [],
      },
      {
        id: 'msg-compare-turn-1-a',
        role: 'assistant',
        content: 'Jawaban A pertama',
        generationRuns: [
          {
            id: TURN_ONE_MODEL_A_RUN,
            modelId: 'model-a',
            routerModelId: 'test/router-a',
            status: 'completed',
            content: 'Jawaban A pertama',
            comparisonRunId: 'comparison-turn-1',
            messageId: 'msg-compare-turn-1-a',
            rating: 'dislike',
            ratingReason: 'inaccurate',
          },
        ],
      },
      {
        id: 'msg-compare-turn-1-b',
        role: 'assistant',
        content: 'Jawaban B pertama',
        generationRuns: [
          {
            id: TURN_ONE_MODEL_B_RUN,
            modelId: 'model-b',
            routerModelId: 'test/router-b',
            status: 'completed',
            content: 'Jawaban B pertama',
            comparisonRunId: 'comparison-turn-1',
            messageId: 'msg-compare-turn-1-b',
            rating: null,
            ratingReason: null,
          },
        ],
      },
      {
        id: 'msg-user-turn-2',
        role: 'user',
        content: 'Pertanyaan kedua',
        generationRuns: [],
      },
      {
        id: 'msg-compare-turn-2-a',
        role: 'assistant',
        content: 'Jawaban A kedua',
        generationRuns: [
          {
            id: TURN_TWO_MODEL_A_RUN,
            modelId: 'model-a',
            routerModelId: 'test/router-a',
            status: 'completed',
            content: 'Jawaban A kedua',
            comparisonRunId: 'comparison-turn-2',
            messageId: 'msg-compare-turn-2-a',
            rating: 'like',
            ratingReason: null,
          },
        ],
      },
    ])

    const firstTurn = hydrated[1]
    const secondTurn = hydrated[3]
    expect(firstTurn.compareGenerations).toHaveLength(2)
    expect(firstTurn.compareGenerations?.[0]).toMatchObject({
      serverGenerationId: TURN_ONE_MODEL_A_RUN,
      responseRating: { rating: 'dislike', reason: 'inaccurate' },
    })
    expect(firstTurn.compareGenerations?.[1]).not.toHaveProperty(
      'responseRating',
    )
    expect(secondTurn.compareGenerations?.[0]).toMatchObject({
      serverGenerationId: TURN_TWO_MODEL_A_RUN,
      responseRating: { rating: 'like', reason: null },
    })
  })
})
