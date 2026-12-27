import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Composer } from '../../src/components/chat/Composer'

vi.mock('../../src/components/chat/useModelCatalog', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../src/components/chat/useModelCatalog')
    >()
  return { ...actual, useModelCatalog: () => [] }
})

function setScrollHeight(textarea: HTMLTextAreaElement, value: number) {
  Object.defineProperty(textarea, 'scrollHeight', {
    configurable: true,
    get: () => value,
  })
}

describe('Composer textarea auto-resize', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('keeps typed text intact across per-keystroke input of a long prompt', () => {
    render(<Composer credits={100} onSend={vi.fn()} />)

    const textarea = screen.getByTestId('composer-input') as HTMLTextAreaElement
    const prompt =
      'Tolong jelaskan cara kerja search engine modern secara lengkap, termasuk crawling, indexing, ranking, dan contoh penggunaan pada aplikasi nyata.'

    for (let i = 1; i <= prompt.length; i += 1) {
      fireEvent.change(textarea, { target: { value: prompt.slice(0, i) } })
    }

    expect(textarea.value).toBe(prompt)
  })

  it('clamps the height between 56px and 240px and resets when cleared', () => {
    render(<Composer credits={100} onSend={vi.fn()} />)

    const textarea = screen.getByTestId('composer-input') as HTMLTextAreaElement

    setScrollHeight(textarea, 900)
    fireEvent.change(textarea, { target: { value: 'x'.repeat(400) } })
    expect(textarea.style.height).toBe('240px')
    expect(textarea.style.overflowY).toBe('auto')

    setScrollHeight(textarea, 40)
    fireEvent.change(textarea, { target: { value: 'short' } })
    expect(textarea.style.height).toBe('56px')
    expect(textarea.style.overflowY).toBe('hidden')

    setScrollHeight(textarea, 56)
    fireEvent.change(textarea, { target: { value: '' } })
    expect(textarea.value).toBe('')
    expect(textarea.style.height).toBe('56px')
  })

  it('does not re-measure on a timer after content changes', () => {
    vi.useFakeTimers()
    render(<Composer credits={100} onSend={vi.fn()} />)

    const textarea = screen.getByTestId('composer-input') as HTMLTextAreaElement
    const scrollHeightSpy = vi.spyOn(textarea, 'scrollHeight', 'get')
    scrollHeightSpy.mockReturnValue(120)

    fireEvent.change(textarea, { target: { value: 'baris pertama' } })
    const readsAfterInput = scrollHeightSpy.mock.calls.length

    vi.advanceTimersByTime(200)
    expect(scrollHeightSpy.mock.calls.length).toBe(readsAfterInput)
    expect(textarea.style.height).toBe('120px')

    vi.useRealTimers()
  })
})
