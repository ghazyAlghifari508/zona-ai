import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  type ChatMessage,
  MessageList,
} from '../../src/components/chat/MessageList'
import { ModelColumn } from '../../src/components/chat/ModelColumn'

vi.mock('../../src/components/chat/useModelCatalog', () => ({
  useModelCatalog: () => [
    { id: 'model-a', displayName: 'Model Alpha', creditCost: 1 },
    { id: 'model-b', displayName: 'Model Beta', creditCost: 1 },
  ],
  findCatalogEntry: (
    catalog: Array<{ id: string; displayName: string }>,
    id: string,
  ) => catalog.find((m) => m.id === id) ?? { id, displayName: id },
}))

type CompareGeneration = NonNullable<ChatMessage['compareGenerations']>[number]
type ContentMetrics = { scrollHeight: number; clientHeight: number }

const FITTING_CONTENT: ContentMetrics = { scrollHeight: 200, clientHeight: 200 }
const OVERFLOWING_CONTENT: ContentMetrics = {
  scrollHeight: 960,
  clientHeight: 300,
}
const LONG_RESPONSE = 'Paragraf panjang untuk menguji mode baca. '.repeat(40)

let contentMetrics: ContentMetrics = FITTING_CONTENT

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = []
  disconnectCount = 0
  private readonly onResize: () => void

  constructor(onResize: () => void) {
    this.onResize = onResize
    FakeResizeObserver.instances.push(this)
  }

  observe() {}

  unobserve() {}

  disconnect() {
    this.disconnectCount += 1
  }

  notify() {
    this.onResize()
  }
}

function notifyResizeObservers() {
  act(() => {
    for (const observer of FakeResizeObserver.instances) observer.notify()
  })
}

function isContentRegion(element: Element) {
  return element.getAttribute('data-testid') === 'model-column-content'
}

function generation(
  id: string,
  modelId: string,
  content = LONG_RESPONSE,
): CompareGeneration {
  return { id, modelId, status: 'completed', content }
}

function conversationMessages(turns: CompareGeneration[][]): ChatMessage[] {
  return turns.flatMap((generations, index) => [
    {
      id: `user-${index}`,
      role: 'user' as const,
      content: `Pertanyaan ${index + 1}`,
    },
    {
      id: `assistant-${index}`,
      role: 'assistant' as const,
      content: '',
      compareGenerations: generations,
    },
  ])
}

function readingToggle(generationId: string) {
  return screen.getByTestId(`reading-toggle-${generationId}`)
}

function isReading(generationId: string) {
  return readingToggle(generationId).getAttribute('aria-pressed') === 'true'
}

beforeEach(() => {
  contentMetrics = FITTING_CONTENT
  FakeResizeObserver.instances = []
  vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(
    function (this: Element) {
      return isContentRegion(this) ? contentMetrics.scrollHeight : 0
    },
  )
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(
    function (this: Element) {
      return isContentRegion(this) ? contentMetrics.clientHeight : 0
    },
  )
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, 'clipboard')
})

describe('Compare card reading mode: overflow detection', () => {
  it('offers the reading control only when rendered content overflows the card', () => {
    contentMetrics = FITTING_CONTENT
    const { unmount } = render(
      <ModelColumn generation={generation('gen-short', 'model-a', 'Singkat')} />,
    )
    expect(screen.queryByTestId('reading-toggle-gen-short')).toBeNull()
    unmount()

    contentMetrics = OVERFLOWING_CONTENT
    render(<ModelColumn generation={generation('gen-long', 'model-a')} />)
    expect(screen.getByTestId('reading-toggle-gen-long')).toBeTruthy()
  })

  it('reveals the control when streamed content grows past the card height', () => {
    contentMetrics = FITTING_CONTENT
    const { rerender } = render(
      <ModelColumn
        generation={{
          id: 'gen-stream',
          modelId: 'model-a',
          status: 'streaming',
          content: 'Awal jawaban',
        }}
      />,
    )
    expect(screen.queryByTestId('reading-toggle-gen-stream')).toBeNull()

    contentMetrics = OVERFLOWING_CONTENT
    rerender(
      <ModelColumn
        generation={{
          id: 'gen-stream',
          modelId: 'model-a',
          status: 'streaming',
          content: LONG_RESPONSE,
        }}
      />,
    )
    notifyResizeObservers()
    expect(screen.getByTestId('reading-toggle-gen-stream')).toBeTruthy()
  })

  it('withdraws the control and ends reading mode when the content fits again', () => {
    contentMetrics = OVERFLOWING_CONTENT
    render(<ModelColumn generation={generation('gen-shrink', 'model-a')} />)
    fireEvent.click(readingToggle('gen-shrink'))
    expect(isReading('gen-shrink')).toBe(true)

    contentMetrics = FITTING_CONTENT
    notifyResizeObservers()
    expect(screen.queryByTestId('reading-toggle-gen-shrink')).toBeNull()

    contentMetrics = OVERFLOWING_CONTENT
    notifyResizeObservers()
    expect(isReading('gen-shrink')).toBe(false)
  })

  it('keeps reading mode while the card has no layout box', () => {
    contentMetrics = OVERFLOWING_CONTENT
    render(<ModelColumn generation={generation('gen-skipped', 'model-a')} />)
    fireEvent.click(readingToggle('gen-skipped'))

    contentMetrics = { scrollHeight: 0, clientHeight: 0 }
    notifyResizeObservers()
    expect(isReading('gen-skipped')).toBe(true)

    contentMetrics = OVERFLOWING_CONTENT
    notifyResizeObservers()
    expect(isReading('gen-skipped')).toBe(true)
  })

  it('disconnects the resize observers when the card unmounts', () => {
    contentMetrics = OVERFLOWING_CONTENT
    const { unmount } = render(
      <ModelColumn generation={generation('gen-observed', 'model-a')} />,
    )
    expect(FakeResizeObserver.instances.length).toBeGreaterThan(0)
    unmount()
    for (const observer of FakeResizeObserver.instances) {
      expect(observer.disconnectCount).toBe(1)
    }
  })
})

describe('Compare card reading mode: activation and deactivation', () => {
  beforeEach(() => {
    contentMetrics = OVERFLOWING_CONTENT
  })

  it('switches only the chosen card into reading mode and back out', () => {
    render(
      <MessageList
        messages={conversationMessages([
          [generation('gen-a', 'model-a'), generation('gen-b', 'model-b')],
        ])}
        hasUsedCompareMode
      />,
    )
    fireEvent.click(readingToggle('gen-a'))
    expect(isReading('gen-a')).toBe(true)
    expect(isReading('gen-b')).toBe(false)

    fireEvent.click(readingToggle('gen-a'))
    expect(isReading('gen-a')).toBe(false)
  })

  it('hands reading mode to the newly chosen card so a conversation keeps at most one', () => {
    render(
      <MessageList
        messages={conversationMessages([
          [generation('gen-a', 'model-a'), generation('gen-b', 'model-b')],
        ])}
        hasUsedCompareMode
      />,
    )
    fireEvent.click(readingToggle('gen-a'))
    fireEvent.click(readingToggle('gen-b'))
    expect(isReading('gen-a')).toBe(false)
    expect(isReading('gen-b')).toBe(true)
  })

  it('isolates reading mode per generation when the same model answers in several turns', () => {
    render(
      <MessageList
        messages={conversationMessages([
          [generation('turn-1-gen', 'model-a')],
          [generation('turn-2-gen', 'model-a')],
        ])}
        hasUsedCompareMode
      />,
    )
    fireEvent.click(readingToggle('turn-1-gen'))
    expect(isReading('turn-1-gen')).toBe(true)
    expect(isReading('turn-2-gen')).toBe(false)

    fireEvent.click(readingToggle('turn-2-gen'))
    expect(isReading('turn-1-gen')).toBe(false)
    expect(isReading('turn-2-gen')).toBe(true)
  })

  it('leaves reading mode on Escape', () => {
    render(
      <MessageList
        messages={conversationMessages([[generation('gen-esc', 'model-a')]])}
        hasUsedCompareMode
      />,
    )
    fireEvent.click(readingToggle('gen-esc'))
    expect(isReading('gen-esc')).toBe(true)

    fireEvent.keyDown(readingToggle('gen-esc'), { key: 'Escape' })
    expect(isReading('gen-esc')).toBe(false)
  })

  it('does not carry reading mode into a remounted conversation view', () => {
    const { rerender } = render(
      <MessageList
        key="conversation-a"
        messages={conversationMessages([
          [generation('shared-gen', 'model-a')],
        ])}
        hasUsedCompareMode
      />,
    )
    fireEvent.click(readingToggle('shared-gen'))
    expect(isReading('shared-gen')).toBe(true)

    rerender(
      <MessageList
        key="conversation-b"
        messages={conversationMessages([
          [generation('shared-gen', 'model-a')],
        ])}
        hasUsedCompareMode
      />,
    )
    expect(isReading('shared-gen')).toBe(false)
  })

  it('keeps reading mode when the same generation remounts inside the conversation', () => {
    const { rerender } = render(
      <MessageList
        messages={conversationMessages([
          [generation('gen-remount', 'model-a')],
        ])}
        hasUsedCompareMode
      />,
    )
    fireEvent.click(readingToggle('gen-remount'))
    expect(isReading('gen-remount')).toBe(true)

    const remountedMessages = conversationMessages([
      [generation('gen-remount', 'model-a')],
    ]).map((message) =>
      message.id === 'assistant-0'
        ? { ...message, id: 'assistant-0-remounted' }
        : message,
    )
    rerender(<MessageList messages={remountedMessages} hasUsedCompareMode />)
    expect(isReading('gen-remount')).toBe(true)
  })

  it('makes the content region keyboard reachable only while reading', () => {
    render(<ModelColumn generation={generation('gen-focus', 'model-a')} />)
    const content = screen.getByTestId('model-column-content')
    expect(content.tabIndex).toBe(-1)

    fireEvent.click(readingToggle('gen-focus'))
    expect(content.tabIndex).toBe(0)

    fireEvent.click(readingToggle('gen-focus'))
    expect(content.tabIndex).toBe(-1)
  })
})

describe('Compare card reading mode: preservation', () => {
  beforeEach(() => {
    contentMetrics = OVERFLOWING_CONTENT
  })

  it('keeps the card structure and response data unchanged while reading', () => {
    const onRetry = vi.fn()
    const onStop = vi.fn()
    const onCopy = vi.fn()
    render(
      <ModelColumn
        generation={generation('gen-keep', 'model-a')}
        onRetry={onRetry}
        onStop={onStop}
        onCopy={onCopy}
      />,
    )
    const card = screen.getByTestId('model-column')
    const header = screen.getByTestId('model-column-header')
    const content = screen.getByTestId('model-column-content')

    fireEvent.click(readingToggle('gen-keep'))

    expect(screen.getByTestId('model-column')).toBe(card)
    expect(screen.getByTestId('model-column-header')).toBe(header)
    expect(screen.getByTestId('model-column-content')).toBe(content)
    expect(header.parentElement).toBe(card)
    expect(content.parentElement).toBe(card)
    expect(content.textContent).toContain('Paragraf panjang')
    expect(onRetry).not.toHaveBeenCalled()
    expect(onStop).not.toHaveBeenCalled()
    expect(onCopy).not.toHaveBeenCalled()
  })

  it('copies the complete response both while clipped and while reading', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    render(<ModelColumn generation={generation('gen-copy', 'model-a')} />)

    fireEvent.click(screen.getByTestId('copy-gen-copy'))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText).toHaveBeenLastCalledWith(LONG_RESPONSE)

    fireEvent.click(readingToggle('gen-copy'))
    fireEvent.click(screen.getByTestId('copy-gen-copy'))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2))
    expect(writeText).toHaveBeenLastCalledWith(LONG_RESPONSE)
  })
})
