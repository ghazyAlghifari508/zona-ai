import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  type ChatMessage,
  MessageList,
} from '../../src/components/chat/MessageList'
import {
  ResponseRatingControls,
  ResponseRatingPendingProvider,
} from '../../src/components/chat/ResponseRatingControls'
import { NEUTRAL_RESPONSE_RATING } from '../../src/lib/chat/response-rating'

vi.mock('../../src/components/chat/useModelCatalog', () => ({
  useModelCatalog: () => [],
  findCatalogEntry: (_catalog: unknown[], id: string) => ({
    id,
    displayName: id,
  }),
}))

const SAVING_GENERATION = '81000000-0000-4000-8000-000000000001'
const IDLE_GENERATION = '81000000-0000-4000-8000-000000000002'
const SAVING = new Set([SAVING_GENERATION])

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

function isBusy(testId: string) {
  return screen.getByTestId(testId).getAttribute('aria-busy') === 'true'
}

describe('response rating pending state', () => {
  it('marks both controls of a generation that is being saved as busy', () => {
    render(
      <ResponseRatingPendingProvider value={SAVING}>
        <ResponseRatingControls
          testId="rating-saving"
          generationRunId={SAVING_GENERATION}
          state={{ rating: 'like', reason: null }}
          onChange={vi.fn()}
        />
      </ResponseRatingPendingProvider>,
    )

    expect(isBusy('rating-saving-like')).toBe(true)
    expect(isBusy('rating-saving-dislike')).toBe(true)
    expect(
      screen.getByTestId('rating-saving-like').getAttribute('aria-pressed'),
    ).toBe('true')
  })

  it('leaves controls idle when their generation is not being saved', () => {
    render(
      <ResponseRatingPendingProvider value={SAVING}>
        <ResponseRatingControls
          testId="rating-idle"
          generationRunId={IDLE_GENERATION}
          state={NEUTRAL_RESPONSE_RATING}
          onChange={vi.fn()}
        />
      </ResponseRatingPendingProvider>,
    )

    expect(isBusy('rating-idle-like')).toBe(false)
    expect(isBusy('rating-idle-dislike')).toBe(false)
  })

  it('shows a single chat rating as busy while the list reports it as saving', () => {
    const messages: ChatMessage[] = [
      {
        id: 'assistant-saving',
        role: 'assistant',
        content: 'Jawaban yang sedang disimpan',
        modelId: 'model-a',
        generationRunId: SAVING_GENERATION,
      },
    ]

    render(
      <MessageList
        messages={messages}
        responseRatingPendingIds={SAVING}
        onRateResponse={vi.fn()}
      />,
    )

    expect(isBusy(`response-rating-${SAVING_GENERATION}-like`)).toBe(true)
  })
})
