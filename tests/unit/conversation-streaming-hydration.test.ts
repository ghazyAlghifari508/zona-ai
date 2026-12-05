import { describe, expect, it } from 'vitest'
import { hydrateMessages } from '../../src/lib/utils/conversation-hydration'

describe('conversation streaming hydration', () => {
  it('preserves active single and compare generation states on reload', () => {
    const hydrated = hydrateMessages([
      {
        id: 'user-message',
        role: 'user',
        content: 'Prompt',
        generationRuns: [],
      },
      {
        id: 'single-assistant',
        role: 'assistant',
        content: '',
        generationRuns: [
          {
            id: 'single-generation',
            modelId: 'auto',
            routerModelId: 'provider/model',
            status: 'streaming',
            content: '',
            comparisonRunId: null,
          },
        ],
      },
      {
        id: 'compare-assistant',
        role: 'assistant',
        content: '',
        generationRuns: [
          {
            id: 'compare-generation-1',
            modelId: 'model-a',
            routerModelId: 'provider/model-a',
            status: 'streaming',
            content: '',
            comparisonRunId: 'comparison-run',
          },
        ],
      },
      {
        id: 'compare-assistant-2',
        role: 'assistant',
        content: '',
        generationRuns: [
          {
            id: 'compare-generation-2',
            modelId: 'model-b',
            routerModelId: 'provider/model-b',
            status: 'completed',
            content: 'done',
            comparisonRunId: 'comparison-run',
          },
        ],
      },
    ])

    expect(hydrated[1]).toMatchObject({
      id: 'single-assistant',
      streaming: true,
    })
    expect(hydrated[2]).toMatchObject({
      id: 'compare-assistant',
      streaming: true,
      compareGenerations: [
        expect.objectContaining({ status: 'streaming' }),
        expect.objectContaining({ status: 'completed' }),
      ],
    })
  })
})
