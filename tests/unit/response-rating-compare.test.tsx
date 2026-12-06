import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  type ChatMessage,
  MessageList,
} from '../../src/components/chat/MessageList'

vi.mock('../../src/components/chat/useModelCatalog', () => ({
  useModelCatalog: () => [],
  findCatalogEntry: (_catalog: unknown[], id: string) => ({
    id,
    displayName: id,
  }),
}))

type CompareGeneration = NonNullable<ChatMessage['compareGenerations']>[number]

const FIRST_TURN_MODEL_A = '70000000-0000-4000-8000-000000000001'
const FIRST_TURN_MODEL_B = '70000000-0000-4000-8000-000000000002'
const SECOND_TURN_MODEL_A = '70000000-0000-4000-8000-000000000003'

class FakeResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function compareResponse(
  serverGenerationId: string,
  modelId: string,
  overrides: Partial<CompareGeneration> = {},
): CompareGeneration {
  return {
    id: serverGenerationId,
    serverGenerationId,
    modelId,
    status: 'completed',
    content: 'Jawaban perbandingan yang lengkap',
    ...overrides,
  }
}

function compareTurn(
  id: string,
  generations: CompareGeneration[],
): ChatMessage[] {
  return [
    { id: `${id}-question`, role: 'user', content: 'Pertanyaan perbandingan' },
    { id, role: 'assistant', content: '', compareGenerations: generations },
  ]
}

function headerOf(generationId: string) {
  const header = screen
    .getAllByTestId('model-column-header')
    .find((element) => within(element).queryByTestId(`copy-${generationId}`))
  if (!header) throw new Error('Compare card header was not rendered')
  return header
}

function ratingControl(generationId: string, rating: 'like' | 'dislike') {
  return screen.queryByTestId(`response-rating-${generationId}-${rating}`)
}

function isPressed(element: HTMLElement) {
  return element.getAttribute('aria-pressed') === 'true'
}

describe('compare card response rating controls', () => {
  it('offers like and dislike in the header next to the copy action', () => {
    render(
      <MessageList
        messages={compareTurn('turn-1', [
          compareResponse(FIRST_TURN_MODEL_A, 'model-a'),
        ])}
        hasUsedCompareMode
        onRateResponse={vi.fn()}
      />,
    )

    const header = headerOf(FIRST_TURN_MODEL_A)
    expect(
      within(header).getByTestId(`response-rating-${FIRST_TURN_MODEL_A}-like`),
    ).toBeTruthy()
    expect(
      within(header).getByTestId(
        `response-rating-${FIRST_TURN_MODEL_A}-dislike`,
      ),
    ).toBeTruthy()
    expect(
      within(header).getByTestId(`copy-${FIRST_TURN_MODEL_A}`),
    ).toBeTruthy()
  })

  it('reports the rating with the generation server id', () => {
    const onRateResponse = vi.fn()
    render(
      <MessageList
        messages={compareTurn('turn-1', [
          compareResponse(FIRST_TURN_MODEL_A, 'model-a'),
        ])}
        hasUsedCompareMode
        onRateResponse={onRateResponse}
      />,
    )

    fireEvent.click(ratingControl(FIRST_TURN_MODEL_A, 'dislike') as HTMLElement)

    expect(onRateResponse).toHaveBeenCalledWith(FIRST_TURN_MODEL_A, {
      rating: 'dislike',
      reason: null,
    })
  })

  it('keeps the rating of the same model separate across turns', () => {
    const messages = [
      ...compareTurn('turn-1', [
        compareResponse(FIRST_TURN_MODEL_A, 'model-a', {
          responseRating: { rating: 'dislike', reason: 'inaccurate' },
        }),
        compareResponse(FIRST_TURN_MODEL_B, 'model-b'),
      ]),
      ...compareTurn('turn-2', [
        compareResponse(SECOND_TURN_MODEL_A, 'model-a'),
      ]),
    ]
    render(
      <MessageList
        messages={messages}
        hasUsedCompareMode
        onRateResponse={vi.fn()}
      />,
    )

    expect(
      isPressed(ratingControl(FIRST_TURN_MODEL_A, 'dislike') as HTMLElement),
    ).toBe(true)
    expect(
      isPressed(ratingControl(SECOND_TURN_MODEL_A, 'dislike') as HTMLElement),
    ).toBe(false)
    expect(
      isPressed(ratingControl(FIRST_TURN_MODEL_B, 'like') as HTMLElement),
    ).toBe(false)
  })

  it('stays hidden for a compare response without a confirmed server generation id', () => {
    render(
      <MessageList
        messages={compareTurn('turn-1', [
          compareResponse('client-temporary-id', 'model-a', {
            serverGenerationId: undefined,
          }),
        ])}
        hasUsedCompareMode
        onRateResponse={vi.fn()}
      />,
    )

    expect(ratingControl('client-temporary-id', 'like')).toBeNull()
  })

  it('stays hidden while a compare response is still streaming', () => {
    render(
      <MessageList
        messages={compareTurn('turn-1', [
          compareResponse(FIRST_TURN_MODEL_A, 'model-a', {
            status: 'streaming',
            content: 'Sedang berjalan',
          }),
        ])}
        hasUsedCompareMode
        onRateResponse={vi.fn()}
      />,
    )

    expect(ratingControl(FIRST_TURN_MODEL_A, 'like')).toBeNull()
  })

  it('stays hidden for failed and artifact compare responses', () => {
    render(
      <MessageList
        messages={[
          ...compareTurn('turn-1', [
            compareResponse(FIRST_TURN_MODEL_A, 'model-a', {
              status: 'failed',
              content: '',
              error: { message: 'Gagal', code: 'ERR-016' },
            }),
          ]),
          ...compareTurn('turn-2', [
            compareResponse(SECOND_TURN_MODEL_A, 'model-a', {
              content: '',
              artifact: {
                artifactId: '70000000-0000-4000-8000-000000000011',
                versionId: '70000000-0000-4000-8000-000000000012',
                attachmentId: '70000000-0000-4000-8000-000000000013',
                generationId: SECOND_TURN_MODEL_A,
                kind: 'checklist',
                title: 'Checklist',
                fileName: 'checklist.md',
                fileSize: 512,
                mimeType: 'text/markdown',
                version: 1,
                modelId: 'model-a',
                routerModelId: 'test/router',
              },
            }),
          ]),
        ]}
        hasUsedCompareMode
        onRateResponse={vi.fn()}
      />,
    )

    expect(ratingControl(FIRST_TURN_MODEL_A, 'like')).toBeNull()
    expect(ratingControl(SECOND_TURN_MODEL_A, 'like')).toBeNull()
  })

  it('keeps the copy action beside the rating controls', () => {
    render(
      <MessageList
        messages={compareTurn('turn-1', [
          compareResponse(FIRST_TURN_MODEL_A, 'model-a'),
        ])}
        hasUsedCompareMode
        onRateResponse={vi.fn()}
      />,
    )

    expect(
      within(headerOf(FIRST_TURN_MODEL_A)).getByTestId(
        `copy-${FIRST_TURN_MODEL_A}`,
      ),
    ).toBeTruthy()
    expect(ratingControl(FIRST_TURN_MODEL_A, 'like')).not.toBeNull()
  })
})
