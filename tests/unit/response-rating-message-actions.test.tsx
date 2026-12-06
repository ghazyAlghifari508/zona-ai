import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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

const RUN_ID = '50000000-0000-4000-8000-000000000001'
const LIKE_TEST_ID = `response-rating-${RUN_ID}-like`
const DISLIKE_TEST_ID = `response-rating-${RUN_ID}-dislike`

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

function assistantResponse(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: 'assistant-1',
    role: 'assistant',
    content: 'Jawaban yang lengkap',
    modelId: 'model-a',
    generationRunId: RUN_ID,
    ...overrides,
  }
}

function renderMessages(
  messages: ChatMessage[],
  onRateResponse?: (generationRunId: string, next: unknown) => void,
) {
  render(<MessageList messages={messages} onRateResponse={onRateResponse} />)
}

describe('single chat response rating controls', () => {
  it('offers like and dislike beside the copy action of a completed response', () => {
    renderMessages([assistantResponse()], vi.fn())

    expect(screen.getByTestId('copy-assistant-1')).toBeTruthy()
    expect(screen.getByTestId(LIKE_TEST_ID)).toBeTruthy()
    expect(screen.getByTestId(DISLIKE_TEST_ID)).toBeTruthy()
  })

  it('reports the chosen rating with the server generation id', () => {
    const onRateResponse = vi.fn()
    renderMessages([assistantResponse()], onRateResponse)

    fireEvent.click(screen.getByTestId(LIKE_TEST_ID))

    expect(onRateResponse).toHaveBeenCalledWith(RUN_ID, {
      rating: 'like',
      reason: null,
    })
  })

  it('shows a rating restored from history as pressed', () => {
    renderMessages(
      [
        assistantResponse({
          responseRating: { rating: 'dislike', reason: 'other' },
        }),
      ],
      vi.fn(),
    )

    expect(
      screen.getByTestId(DISLIKE_TEST_ID).getAttribute('aria-pressed'),
    ).toBe('true')
    expect(screen.getByTestId(LIKE_TEST_ID).getAttribute('aria-pressed')).toBe(
      'false',
    )
  })

  it('stays hidden when the list has no rating handler', () => {
    renderMessages([assistantResponse()])

    expect(screen.queryByTestId(LIKE_TEST_ID)).toBeNull()
  })

  it('stays hidden for user messages', () => {
    renderMessages(
      [{ id: 'user-1', role: 'user', content: 'Pertanyaan saya' }],
      vi.fn(),
    )

    expect(screen.queryByTestId(LIKE_TEST_ID)).toBeNull()
  })

  it('stays hidden while the response is still streaming', () => {
    renderMessages([assistantResponse({ streaming: true })], vi.fn())

    expect(screen.queryByTestId(LIKE_TEST_ID)).toBeNull()
  })

  it('stays hidden for failed and empty responses', () => {
    renderMessages(
      [
        assistantResponse({
          content: '',
          errorCode: 'ERR-001',
          errorMessage: 'Gagal memproses permintaan',
        }),
      ],
      vi.fn(),
    )

    expect(screen.queryByTestId(LIKE_TEST_ID)).toBeNull()
  })

  it('stays hidden for artifact responses', () => {
    renderMessages(
      [
        assistantResponse({
          artifactStatus: 'completed',
          artifactKind: 'prd',
          artifact: {
            kind: 'prd',
            attachmentId: '50000000-0000-4000-8000-000000000009',
            fileName: 'prd.md',
            fileSize: 1024,
            mimeType: 'text/markdown',
          },
        }),
      ],
      vi.fn(),
    )

    expect(screen.queryByTestId(LIKE_TEST_ID)).toBeNull()
  })

  it('stays hidden until the response has a confirmed server generation id', () => {
    renderMessages([assistantResponse({ generationRunId: undefined })], vi.fn())

    expect(screen.queryByTestId(LIKE_TEST_ID)).toBeNull()
  })
})
