import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  type ChatMessage,
  MessageList,
} from '../../src/components/chat/MessageList'
import {
  applyResponseRatingToMessages,
  findResponseRating,
} from '../../src/lib/chat/conversation-messages'
import {
  isSameResponseRating,
  type ResponseRatingState,
} from '../../src/lib/chat/response-rating'
import {
  createResponseRatingSync,
  type ResponseRatingSync,
} from '../../src/lib/chat/response-rating-sync'

vi.mock('../../src/components/chat/useModelCatalog', () => ({
  useModelCatalog: () => [],
  findCatalogEntry: (_catalog: unknown[], id: string) => ({
    id,
    displayName: id,
  }),
}))

const RUN = '91000000-0000-4000-8000-000000000001'
const LIKED: ResponseRatingState = { rating: 'like', reason: null }

type Send = (
  generationRunId: string,
  state: ResponseRatingState,
) => Promise<ResponseRatingState>

type PendingSave = {
  finish: (saved: ResponseRatingState) => void
  fail: (error: Error) => void
}

class FakeResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function assistantResponse(): ChatMessage {
  return {
    id: 'assistant-1',
    role: 'assistant',
    content: 'Jawaban fixture yang lengkap',
    modelId: 'model-a',
    generationRunId: RUN,
  }
}

function controllableSend() {
  const saves: PendingSave[] = []
  const send = vi.fn<Send>(
    () =>
      new Promise<ResponseRatingState>((finish, fail) => {
        saves.push({ finish, fail })
      }),
  )
  return { send, saves }
}

function RatingHarness({
  send,
  onFailure,
}: {
  send: Send
  onFailure: () => void
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    assistantResponse(),
  ])
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  )
  const [sync] = useState<ResponseRatingSync>(() =>
    createResponseRatingSync({
      send,
      apply: (generationRunId, state) =>
        setMessages((current) =>
          applyResponseRatingToMessages(current, generationRunId, state),
        ),
      onFailure,
      onPendingChange: setPendingIds,
    }),
  )

  function rate(generationRunId: string, next: ResponseRatingState) {
    const current = findResponseRating(messages, generationRunId)
    if (isSameResponseRating(current, next)) return
    sync.request(generationRunId, next, current)
  }

  return (
    <MessageList
      messages={messages}
      responseRatingPendingIds={pendingIds}
      onRateResponse={rate}
    />
  )
}

function likeControl() {
  return screen.getByTestId(`response-rating-${RUN}-like`)
}

function dislikeControl() {
  return screen.getByTestId(`response-rating-${RUN}-dislike`)
}

function isPressed(element: HTMLElement) {
  return element.getAttribute('aria-pressed') === 'true'
}

function isBusy(element: HTMLElement) {
  return element.getAttribute('aria-busy') === 'true'
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('response rating interaction in the message list', () => {
  it('shows the choice at once and returns to the saved state when saving fails', async () => {
    const send = vi.fn<Send>(() => Promise.reject(new Error('network down')))
    const onFailure = vi.fn()
    render(<RatingHarness send={send} onFailure={onFailure} />)

    fireEvent.click(likeControl())
    expect(isPressed(likeControl())).toBe(true)

    await waitFor(() => expect(onFailure).toHaveBeenCalledTimes(1))
    expect(isPressed(likeControl())).toBe(false)
    expect(isBusy(likeControl())).toBe(false)
  })

  it('marks the rating busy only while its save is in flight', async () => {
    const { send, saves } = controllableSend()
    render(<RatingHarness send={send} onFailure={vi.fn()} />)

    fireEvent.click(likeControl())
    expect(isBusy(likeControl())).toBe(true)

    await act(async () => saves[0]?.finish(LIKED))
    expect(isBusy(likeControl())).toBe(false)
    expect(isPressed(likeControl())).toBe(true)
  })

  it('sends one request for rapid clicks and settles on the last choice', async () => {
    const { send, saves } = controllableSend()
    render(<RatingHarness send={send} onFailure={vi.fn()} />)

    fireEvent.click(likeControl())
    fireEvent.click(dislikeControl())
    fireEvent.click(likeControl())
    expect(send).toHaveBeenCalledTimes(1)
    expect(isPressed(likeControl())).toBe(true)

    await act(async () => saves[0]?.finish(LIKED))

    expect(send).toHaveBeenCalledTimes(1)
    expect(isPressed(likeControl())).toBe(true)
    expect(isBusy(likeControl())).toBe(false)
  })

  it('keeps the newest choice when an earlier save settles after a later click', async () => {
    const { send, saves } = controllableSend()
    render(<RatingHarness send={send} onFailure={vi.fn()} />)

    fireEvent.click(likeControl())
    fireEvent.click(dislikeControl())
    await act(async () => saves[0]?.finish(LIKED))

    expect(send).toHaveBeenCalledTimes(2)
    expect(isPressed(dislikeControl())).toBe(true)
    expect(isPressed(likeControl())).toBe(false)

    await act(async () => saves[1]?.finish({ rating: 'dislike', reason: null }))
    expect(isPressed(dislikeControl())).toBe(true)
    expect(isBusy(dislikeControl())).toBe(false)
  })
})
