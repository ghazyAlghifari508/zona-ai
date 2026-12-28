import {
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useState } from 'react'
import { Composer } from '../../src/components/chat/Composer'
import { getAcceptedPromptHistory } from '../../src/lib/chat/prompt-history'

vi.mock('../../src/components/chat/useModelCatalog', () => ({
  useModelCatalog: () => [
    {
      id: 'auto',
      displayName: 'Auto (Smart Router)',
      vendor: 'ZonaAI',
      provider: 'openai',
      creditCost: 1,
      creditTier: 'standard',
      intelligenceLevel: 3,
      capabilities: { vision: true },
    },
    {
      id: 'gemini-3.7-flash-high',
      displayName: 'Gemini 3.7 Flash',
      vendor: 'Google',
      provider: 'google',
      creditCost: 1,
      creditTier: 'standard',
      intelligenceLevel: 3,
      capabilities: { vision: true },
    },
    {
      id: 'qwen3.8-flash',
      displayName: 'Qwen 3.8 Flash',
      vendor: 'Alibaba',
      provider: 'qwen',
      creditCost: 1,
      creditTier: 'standard',
      intelligenceLevel: 3,
      capabilities: { vision: true },
    },
  ],
  findCatalogEntry: (
    catalog: Array<{ id: string; displayName: string }>,
    id: string,
  ) =>
    catalog.find((m) => m.id === id) ?? {
      id,
      displayName: id,
    },
}))

describe('Composer draft preservation', () => {
  afterEach(cleanup)

  it('preserves draft prompt across multiple configuration changes (model, skill, compare mode)', async () => {
    const onModelChange = vi.fn()
    function FullControlledHarness() {
      const [model, setModel] = useState('auto')
      const [skill, setSkill] = useState('none')
      const [compareEnabled, setCompareEnabled] = useState(false)
      const [compareModelIds, setCompareModelIds] = useState<string[]>([])

      return (
        <Composer
          credits={100}
          modelValue={model}
          onModelChange={(next) => {
            onModelChange(next)
            setModel(next)
          }}
          skillValue={skill}
          onSkillChange={setSkill}
          compareEnabled={compareEnabled}
          onCompareEnabledChange={setCompareEnabled}
          compareModelIds={compareModelIds}
          onCompareModelIdsChange={setCompareModelIds}
          onSend={vi.fn()}
        />
      )
    }

    render(<FullControlledHarness />)

    const textarea = screen.getByTestId('composer-input') as HTMLTextAreaElement
    const longPrompt =
      'Prompt panjang yang sangat berharga dan tidak boleh hilang saat konfigurasi berubah...'
    fireEvent.change(textarea, { target: { value: longPrompt } })
    expect(textarea.value).toBe(longPrompt)

    // 1. Change model to gemini
    fireEvent.click(screen.getByTestId('model-selector-trigger'))
    await waitFor(() => {
      expect(
        screen.getByTestId('model-option-gemini-3.7-flash-high'),
      ).toBeTruthy()
    })
    const opt = screen.getByTestId('model-option-gemini-3.7-flash-high')
    fireEvent.click(opt)
    expect(onModelChange).toHaveBeenCalledWith('gemini-3.7-flash-high')
    expect(textarea.value).toBe(longPrompt)

    // 2. Change model to qwen
    fireEvent.click(screen.getByTestId('model-selector-trigger'))
    await waitFor(() => {
      expect(screen.getByTestId('model-option-qwen3.8-flash')).toBeTruthy()
    })
    fireEvent.click(screen.getByTestId('model-option-qwen3.8-flash'))
    expect(textarea.value).toBe(longPrompt)

    // 3. Change skill
    fireEvent.click(screen.getByTestId('skill-selector-trigger'))
    await waitFor(() => {
      expect(screen.getByTestId('skill-option-checklist')).toBeTruthy()
    })
    fireEvent.click(screen.getByTestId('skill-option-checklist'))
    expect(textarea.value).toBe(longPrompt)

    // 4. Toggle compare mode
    fireEvent.click(screen.getByTestId('model-selector-trigger'))
    await waitFor(() => {
      expect(screen.getByTestId('compare-switch')).toBeTruthy()
    })
    fireEvent.click(screen.getByTestId('compare-switch'))
    expect(textarea.value).toBe(longPrompt)

    // 5. Add model to compare
    if (!screen.queryByTestId('model-option-gemini-3.7-flash-high')) {
      fireEvent.click(screen.getByTestId('model-selector-trigger'))
      await waitFor(() => {
        expect(
          screen.getByTestId('model-option-gemini-3.7-flash-high'),
        ).toBeTruthy()
      })
    }
    fireEvent.click(screen.getByTestId('model-option-gemini-3.7-flash-high'))
    expect(textarea.value).toBe(longPrompt)

    // 6. Add another model to compare
    if (!screen.queryByTestId('model-option-qwen3.8-flash')) {
      fireEvent.click(screen.getByTestId('model-selector-trigger'))
      await waitFor(() => {
        expect(screen.getByTestId('model-option-qwen3.8-flash')).toBeTruthy()
      })
    }
    fireEvent.click(screen.getByTestId('model-option-qwen3.8-flash'))
    expect(textarea.value).toBe(longPrompt)

    // 7. Remove model from compare
    if (!screen.queryByTestId('model-option-gemini-3.7-flash-high')) {
      fireEvent.click(screen.getByTestId('model-selector-trigger'))
      await waitFor(() => {
        expect(
          screen.getByTestId('model-option-gemini-3.7-flash-high'),
        ).toBeTruthy()
      })
    }
    fireEvent.click(screen.getByTestId('model-option-gemini-3.7-flash-high'))
    expect(textarea.value).toBe(longPrompt)

    // 8. Toggle compare mode off
    if (!screen.queryByTestId('compare-switch')) {
      fireEvent.click(screen.getByTestId('model-selector-trigger'))
      await waitFor(() => {
        expect(screen.getByTestId('compare-switch')).toBeTruthy()
      })
    }
    fireEvent.click(screen.getByTestId('compare-switch'))
    expect(textarea.value).toBe(longPrompt)
  })

  it('preserves draft prompt across configuration changes in uncontrolled mode', async () => {
    render(<Composer credits={100} onSend={vi.fn()} />)

    const textarea = screen.getByTestId('composer-input') as HTMLTextAreaElement
    const userPrompt = 'Draft prompt penting dalam mode uncontrolled...'
    fireEvent.change(textarea, { target: { value: userPrompt } })
    expect(textarea.value).toBe(userPrompt)

    // Change model
    fireEvent.click(screen.getByTestId('model-selector-trigger'))
    await waitFor(() => {
      expect(
        screen.getByTestId('model-option-gemini-3.7-flash-high'),
      ).toBeTruthy()
    })
    fireEvent.click(screen.getByTestId('model-option-gemini-3.7-flash-high'))
    expect(textarea.value).toBe(userPrompt)

    // Change skill
    fireEvent.click(screen.getByTestId('skill-selector-trigger'))
    await waitFor(() => {
      expect(screen.getByTestId('skill-option-checklist')).toBeTruthy()
    })
    fireEvent.click(screen.getByTestId('skill-option-checklist'))
    expect(textarea.value).toBe(userPrompt)
  })

  it('landing page flow: syncs parent draft via onDraftChange and retains draft when model changes', async () => {
    function LandingPageHarness() {
      const [draft, setDraft] = useState('')
      const [selectedModel, setSelectedModel] = useState('auto')
      const [selectedSkill, setSelectedSkill] = useState('none')
      const [composerKey, setComposerKey] = useState(0)

      return (
        <div>
          <button
            type="button"
            data-testid="starter-btn"
            onClick={() => {
              setDraft('Starter prompt template')
              setComposerKey((k) => k + 1)
            }}
          >
            Starter
          </button>
          <button
            type="button"
            data-testid="new-chat-btn"
            onClick={() => {
              setDraft('')
              setSelectedModel('auto')
              setSelectedSkill('none')
              setComposerKey((k) => k + 1)
            }}
          >
            New Chat
          </button>
          <div data-testid="parent-draft-display">{draft}</div>
          <Composer
            key={composerKey}
            credits={100}
            initialContent={draft}
            onDraftChange={setDraft}
            modelValue={selectedModel}
            onModelChange={setSelectedModel}
            skillValue={selectedSkill}
            onSkillChange={setSelectedSkill}
            onSend={vi.fn()}
          />
        </div>
      )
    }

    render(<LandingPageHarness />)

    const textarea = screen.getByTestId('composer-input') as HTMLTextAreaElement
    const typedText = 'Pertanyaan panjang buatan user dari landing page'
    fireEvent.change(textarea, { target: { value: typedText } })

    // Verify parent draft state is updated in real time
    expect(screen.getByTestId('parent-draft-display').textContent).toBe(typedText)
    expect(textarea.value).toBe(typedText)

    // Change model - draft MUST NOT be cleared
    fireEvent.click(screen.getByTestId('model-selector-trigger'))
    await waitFor(() => {
      expect(
        screen.getByTestId('model-option-gemini-3.7-flash-high'),
      ).toBeTruthy()
    })
    fireEvent.click(screen.getByTestId('model-option-gemini-3.7-flash-high'))

    expect(textarea.value).toBe(typedText)
    expect(screen.getByTestId('parent-draft-display').textContent).toBe(typedText)

    // Starter button resets draft to starter prompt
    fireEvent.click(screen.getByTestId('starter-btn'))
    const updatedTextarea = screen.getByTestId('composer-input') as HTMLTextAreaElement
    expect(updatedTextarea.value).toBe('Starter prompt template')

    // New chat button resets draft to empty
    fireEvent.click(screen.getByTestId('new-chat-btn'))
    const resetTextarea = screen.getByTestId('composer-input') as HTMLTextAreaElement
    expect(resetTextarea.value).toBe('')
  })

  it('landing round-trip: per-keystroke echo never re-adopts or multiplies onDraftChange calls', () => {
    const onDraftChange = vi.fn()
    function LandingRoundTripHarness() {
      const [draft, setDraft] = useState('')
      return (
        <div>
          <div data-testid="parent-draft">{draft}</div>
          <Composer
            credits={100}
            initialContent={draft}
            onDraftChange={(next) => {
              onDraftChange(next)
              setDraft(next)
            }}
            onSend={vi.fn()}
          />
        </div>
      )
    }

    render(<LandingRoundTripHarness />)
    const textarea = screen.getByTestId('composer-input') as HTMLTextAreaElement
    const prompt =
      'Tolong jelaskan cara kerja search engine modern secara lengkap, termasuk crawling, indexing, ranking, dan contoh penggunaan pada aplikasi nyata.'

    for (let i = 1; i <= prompt.length; i += 1) {
      fireEvent.change(textarea, { target: { value: prompt.slice(0, i) } })
      expect(textarea.value).toBe(prompt.slice(0, i))
      expect(screen.getByTestId('parent-draft').textContent).toBe(
        prompt.slice(0, i),
      )
    }

    expect(onDraftChange).toHaveBeenCalledTimes(prompt.length)
    expect(onDraftChange).toHaveBeenLastCalledWith(prompt)
    expect(textarea.value).toBe(prompt)
    expect(screen.getByTestId('parent-draft').textContent).toBe(prompt)
  })

  it('keeps user-typed text when a parent replays an earlier initialContent after the echo', () => {
    function StaleEchoHarness() {
      const [draft, setDraft] = useState('seed')
      return (
        <div>
          <button
            type="button"
            data-testid="replay-stale-seed"
            onClick={() => setDraft('seed')}
          >
            Replay
          </button>
          <div data-testid="parent-draft">{draft}</div>
          <Composer
            credits={100}
            initialContent={draft}
            onDraftChange={setDraft}
            onSend={vi.fn()}
          />
        </div>
      )
    }

    render(<StaleEchoHarness />)
    const textarea = screen.getByTestId('composer-input') as HTMLTextAreaElement
    expect(textarea.value).toBe('seed')

    const typed = 'seed dan lanjutan yang diketik user'
    fireEvent.change(textarea, { target: { value: typed } })
    expect(textarea.value).toBe(typed)
    expect(screen.getByTestId('parent-draft').textContent).toBe(typed)

    // A stale parent initialContent update must not clobber user typing.
    fireEvent.click(screen.getByTestId('replay-stale-seed'))
    expect(textarea.value).toBe(typed)
  })

  it('adopts a rehydrated guest draft after mount and keeps typing without echo loops', () => {
    const onDraftChange = vi.fn()
    const restored = 'Draf tamu yang dipulihkan dari sessionStorage.'
    function RestoreHarness() {
      const [draft, setDraft] = useState('')
      return (
        <div>
          <button
            type="button"
            data-testid="restore-draft"
            onClick={() => setDraft(restored)}
          >
            Restore
          </button>
          <div data-testid="parent-draft">{draft}</div>
          <Composer
            credits={100}
            initialContent={draft}
            onDraftChange={(next) => {
              onDraftChange(next)
              setDraft(next)
            }}
            onSend={vi.fn()}
          />
        </div>
      )
    }

    render(<RestoreHarness />)
    const textarea = screen.getByTestId('composer-input') as HTMLTextAreaElement
    expect(textarea.value).toBe('')

    fireEvent.click(screen.getByTestId('restore-draft'))
    expect(textarea.value).toBe(restored)
    expect(screen.getByTestId('parent-draft').textContent).toBe(restored)

    const suffix = ' Lanjut mengetik.'
    for (let i = 1; i <= suffix.length; i += 1) {
      const next = restored + suffix.slice(0, i)
      fireEvent.change(textarea, { target: { value: next } })
      expect(textarea.value).toBe(next)
      expect(screen.getByTestId('parent-draft').textContent).toBe(next)
    }

    expect(onDraftChange).toHaveBeenCalledTimes(suffix.length)
    expect(textarea.value).toBe(restored + suffix)
  })

  it('protects user-typed draft prompt when parent initialContent changes asynchronously', async () => {
    function AsyncInitialContentHarness() {
      const [initial, setInitial] = useState('')

      return (
        <div>
          <button
            type="button"
            data-testid="simulate-async-guest-draft"
            onClick={() => setInitial('Late guest draft from storage')}
          >
            Load
          </button>
          <Composer credits={100} initialContent={initial} onSend={vi.fn()} />
        </div>
      )
    }

    render(<AsyncInitialContentHarness />)

    const textarea = screen.getByTestId('composer-input') as HTMLTextAreaElement
    const userPrompt = 'User sudah mengetik prompt panjang sebelum storage siap'
    fireEvent.change(textarea, { target: { value: userPrompt } })
    expect(textarea.value).toBe(userPrompt)

    // Simulate async storage returning a different initialContent
    fireEvent.click(screen.getByTestId('simulate-async-guest-draft'))

    // The user's typed prompt MUST be preserved, not overwritten!
    expect(textarea.value).toBe(userPrompt)
  })

  it('clears draft when message is successfully sent', () => {
    const onSend = vi.fn()
    render(<Composer credits={100} onSend={onSend} />)

    const textarea = screen.getByTestId('composer-input') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: 'Pesan yang akan dikirim' } })
    expect(textarea.value).toBe('Pesan yang akan dikirim')

    fireEvent.click(screen.getByTestId('send-button'))
    expect(onSend).toHaveBeenCalledTimes(1)
    expect(textarea.value).toBe('')
  })

  it('clears draft when user manually deletes the text', () => {
    render(<Composer credits={100} onSend={vi.fn()} />)

    const textarea = screen.getByTestId('composer-input') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: 'Teks awal' } })
    expect(textarea.value).toBe('Teks awal')

    fireEvent.change(textarea, { target: { value: '' } })
    expect(textarea.value).toBe('')
  })
})

describe('Composer prompt history', () => {
  afterEach(cleanup)

  it('keeps accepted user prompts in order and preserves repeated submissions', () => {
    expect(
      getAcceptedPromptHistory([
        { role: 'user', content: 'First prompt' },
        { role: 'assistant', content: 'Model response' },
        { role: 'system', content: 'Hidden instruction' },
        { role: 'user', content: 'Rejected prompt', promptAccepted: false },
        { role: 'user', content: '   ' },
        { role: 'user', content: 'First prompt' },
        { role: 'user', content: 'Compare prompt' },
        { role: 'assistant', content: 'First compared response' },
        { role: 'assistant', content: 'Second compared response' },
      ]),
    ).toEqual(['First prompt', 'First prompt', 'Compare prompt'])
  })

  function pressArrow(
    textarea: HTMLTextAreaElement,
    key: 'ArrowUp' | 'ArrowDown',
    options: KeyboardEventInit = {},
  ) {
    const event = createEvent.keyDown(textarea, { key, ...options })
    fireEvent(textarea, event)
    return event.defaultPrevented
  }

  it('navigates accepted prompts in both directions and restores the empty draft', () => {
    const onSend = vi.fn()
    render(
      <Composer
        onSend={onSend}
        promptHistory={['Prompt paling lama', 'Prompt tengah', 'Prompt terbaru']}
      />,
    )

    const textarea = screen.getByTestId('composer-input') as HTMLTextAreaElement
    expect(pressArrow(textarea, 'ArrowUp')).toBe(true)
    expect(textarea.value).toBe('Prompt terbaru')
    expect(pressArrow(textarea, 'ArrowUp')).toBe(true)
    expect(textarea.value).toBe('Prompt tengah')
    expect(pressArrow(textarea, 'ArrowUp')).toBe(true)
    expect(textarea.value).toBe('Prompt paling lama')
    expect(pressArrow(textarea, 'ArrowUp')).toBe(false)
    expect(textarea.value).toBe('Prompt paling lama')
    expect(pressArrow(textarea, 'ArrowDown')).toBe(true)
    expect(textarea.value).toBe('Prompt tengah')
    expect(pressArrow(textarea, 'ArrowDown')).toBe(true)
    expect(textarea.value).toBe('Prompt terbaru')
    expect(pressArrow(textarea, 'ArrowDown')).toBe(true)
    expect(textarea.value).toBe('')
    expect(onSend).not.toHaveBeenCalled()
  })

  it('preserves a multiline draft and its original caret while navigating', () => {
    render(
      <Composer onSend={vi.fn()} promptHistory={['Prompt sebelumnya']} />,
    )

    const textarea = screen.getByTestId('composer-input') as HTMLTextAreaElement
    const draft = '  Draft baris pertama\nDraft baris kedua  '
    fireEvent.change(textarea, { target: { value: draft } })
    textarea.setSelectionRange(0, 0)

    expect(pressArrow(textarea, 'ArrowUp')).toBe(true)
    expect(textarea.value).toBe('Prompt sebelumnya')
    expect(pressArrow(textarea, 'ArrowDown')).toBe(true)
    expect(textarea.value).toBe(draft)
    expect(textarea.selectionStart).toBe(0)
    expect(textarea.selectionEnd).toBe(0)
  })

  it('leaves multiline caret movement and modified or composing arrows to the browser', () => {
    render(<Composer onSend={vi.fn()} promptHistory={['Old prompt']} />)

    const textarea = screen.getByTestId('composer-input') as HTMLTextAreaElement
    const multiline = 'First line\nSecond line\nThird line'
    fireEvent.change(textarea, { target: { value: multiline } })
    textarea.setSelectionRange(14, 14)
    expect(pressArrow(textarea, 'ArrowUp')).toBe(false)
    expect(textarea.value).toBe(multiline)
    expect(pressArrow(textarea, 'ArrowDown')).toBe(false)
    expect(textarea.value).toBe(multiline)

    textarea.setSelectionRange(0, 0)
    expect(pressArrow(textarea, 'ArrowUp', { shiftKey: true })).toBe(false)
    expect(pressArrow(textarea, 'ArrowUp', { ctrlKey: true })).toBe(false)
    expect(pressArrow(textarea, 'ArrowUp', { isComposing: true })).toBe(false)
    expect(textarea.value).toBe(multiline)
  })

  it('treats edits to recalled prompts as drafts and resets history on conversation change', () => {
    const onSend = vi.fn()
    const { rerender } = render(
      <Composer
        conversationId="conversation-a"
        onSend={onSend}
        promptHistory={['A prompt']}
      />,
    )

    const textarea = screen.getByTestId('composer-input') as HTMLTextAreaElement
    expect(pressArrow(textarea, 'ArrowUp')).toBe(true)
    expect(textarea.value).toBe('A prompt')
    fireEvent.change(textarea, {
      target: { value: 'Edited prompt', selectionStart: 13, selectionEnd: 13 },
    })
    expect(pressArrow(textarea, 'ArrowDown')).toBe(false)
    expect(textarea.value).toBe('Edited prompt')

    fireEvent.change(textarea, { target: { value: '' } })
    expect(pressArrow(textarea, 'ArrowUp')).toBe(true)
    expect(textarea.value).toBe('A prompt')

    rerender(
      <Composer
        conversationId="conversation-b"
        onSend={onSend}
        promptHistory={['B prompt']}
      />,
    )
    textarea.setSelectionRange(0, 0)
    expect(pressArrow(textarea, 'ArrowUp')).toBe(true)
    expect(textarea.value).toBe('B prompt')
    expect(onSend).not.toHaveBeenCalled()
  })
})
