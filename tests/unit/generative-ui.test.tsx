import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { AssistantContent } from '../../src/components/chat/AssistantContent'
import { GenerativeUiPart } from '../../src/components/chat/generative-ui/GenerativeUiPart'
import { buildResponsePartsFromAiContent } from '../../src/lib/generative-ui/ai-content'
import { selectGenerativeUiStrategy } from '../../src/lib/generative-ui/capability'
import {
  getResponseCopyText,
  normalizeResponseParts,
  parseResponseParts,
} from '../../src/lib/generative-ui/parts'
import {
  appendFallbackPart,
  appendTextPart,
  appendUiSpecPart,
} from '../../src/lib/generative-ui/parts-state'
import {
  type GenerativeUiSpec,
  validateGenerativeUiSpec,
} from '../../src/lib/generative-ui/schema'
import { createGenerativeUiSseStream } from '../../src/lib/generative-ui/sse'
import {
  acceptGenerativeUiUpdate,
  applyGenerativeUiAction,
  createGenerativeUiState,
  isGenerativeUiNodeVisible,
  resolveGenerativeUiText,
} from '../../src/lib/generative-ui/state'
import { hydrateMessages } from '../../src/lib/utils/conversation-hydration'

afterEach(cleanup)

function validSpec(raw: unknown): GenerativeUiSpec {
  const result = validateGenerativeUiSpec(raw)
  if (!result.ok) throw new Error(`Expected valid spec: ${result.reason}`)
  return result.spec
}

const toggleSpec = validSpec({
  version: 1,
  id: 'toggle-demo',
  initialState: { show: false },
  root: {
    type: 'Stack',
    id: 'root',
    props: { gap: 'md' },
    children: [
      {
        type: 'Heading',
        id: 'heading',
        props: { text: 'Detail' },
      },
      {
        type: 'Checkbox',
        id: 'check',
        props: { label: 'Tampilkan detail', bind: 'show' },
      },
      {
        type: 'Text',
        id: 'detail',
        props: { text: 'Detail muncul.' },
        visible: { state: 'show', equals: true },
      },
    ],
  },
})

function twoComponentSpec(
  id: string,
  label: string,
  detail: string,
  key: string,
) {
  return validSpec({
    version: 1,
    id,
    initialState: { [key]: false },
    root: {
      type: 'Stack',
      id: `${id}-root`,
      children: [
        {
          type: 'Checkbox',
          id: `${id}-check`,
          props: { label, bind: key },
        },
        {
          type: 'Text',
          id: `${id}-detail`,
          props: { text: detail },
          visible: { state: key, equals: true },
        },
      ],
    },
  })
}

describe('generative UI schema validation', () => {
  it('accepts a composed spec with state, bindings, actions, and visibility', () => {
    const spec = validSpec({
      version: 1,
      id: 'composed',
      initialState: { name: '', done: false },
      root: {
        type: 'Stack',
        id: 'root',
        children: [
          {
            type: 'Input',
            id: 'name-input',
            props: { label: 'Nama', bind: 'name', placeholder: 'Nama' },
          },
          {
            type: 'Button',
            id: 'reset',
            props: {
              label: 'Reset',
              action: { type: 'resetState' },
            },
          },
          {
            type: 'Text',
            id: 'preview',
            props: { text: { state: 'name' } },
            visible: { state: 'done', notEquals: true },
          },
        ],
      },
    })
    expect(spec.root.type).toBe('Stack')
  })

  it('rejects unknown component types', () => {
    const result = validateGenerativeUiSpec({
      version: 1,
      id: 'bad',
      root: { type: 'Iframe', id: 'root' },
    })
    expect(result.ok).toBe(false)
  })

  it('rejects unknown props and executable keys', () => {
    expect(
      validateGenerativeUiSpec({
        version: 1,
        id: 'bad',
        root: {
          type: 'Text',
          id: 'root',
          props: { text: 'Halo', className: 'evil' },
        },
      }).ok,
    ).toBe(false)
    expect(
      validateGenerativeUiSpec({
        version: 1,
        id: 'bad',
        root: {
          type: 'Text',
          id: 'root',
          props: { text: 'Halo' },
          dangerouslySetInnerHTML: { __html: '<img />' },
        },
      }).ok,
    ).toBe(false)
  })

  it('rejects children on leaf components and unknown children', () => {
    expect(
      validateGenerativeUiSpec({
        version: 1,
        id: 'bad',
        root: {
          type: 'Text',
          id: 'root',
          props: { text: 'Halo' },
          children: [{ type: 'Text', id: 'child', props: { text: 'X' } }],
        },
      }).ok,
    ).toBe(false)
  })

  it('rejects unsupported actions, missing state keys, and type mismatches', () => {
    expect(
      validateGenerativeUiSpec({
        version: 1,
        id: 'bad',
        initialState: { flag: false },
        root: {
          type: 'Button',
          id: 'root',
          props: { label: 'X', action: { type: 'navigate', path: 'flag' } },
        },
      }).ok,
    ).toBe(false)
    expect(
      validateGenerativeUiSpec({
        version: 1,
        id: 'bad',
        initialState: { flag: false },
        root: {
          type: 'Button',
          id: 'root',
          props: {
            label: 'X',
            action: { type: 'toggleState', path: 'missing' },
          },
        },
      }).ok,
    ).toBe(false)
    expect(
      validateGenerativeUiSpec({
        version: 1,
        id: 'bad',
        initialState: { count: 0 },
        root: {
          type: 'Button',
          id: 'root',
          props: {
            label: 'X',
            action: { type: 'setState', path: 'count', value: 'one' },
          },
        },
      }).ok,
    ).toBe(false)
  })

  it('rejects duplicate node ids and excessive nesting', () => {
    expect(
      validateGenerativeUiSpec({
        version: 1,
        id: 'bad',
        root: {
          type: 'Stack',
          id: 'root',
          children: [
            { type: 'Text', id: 'same', props: { text: 'A' } },
            { type: 'Text', id: 'same', props: { text: 'B' } },
          ],
        },
      }).ok,
    ).toBe(false)

    let node: Record<string, unknown> = {
      type: 'Text',
      id: 'leaf',
      props: { text: 'X' },
    }
    for (let depth = 0; depth < 12; depth++) {
      node = { type: 'Stack', id: `s${depth}`, children: [node] }
    }
    expect(
      validateGenerativeUiSpec({ version: 1, id: 'deep', root: node }).ok,
    ).toBe(false)
  })

  it('rejects an oversized state map', () => {
    const initialState: Record<string, boolean> = {}
    for (let index = 0; index < 30; index++) {
      initialState[`key${index}`] = false
    }
    expect(
      validateGenerativeUiSpec({
        version: 1,
        id: 'big',
        initialState,
        root: { type: 'Text', id: 'root', props: { text: 'X' } },
      }).ok,
    ).toBe(false)
  })
})

describe('response parts parsing', () => {
  it('renders text, UI, and text in order', () => {
    const content = `Sebelum.\n\n\`\`\`zona-ui\n${JSON.stringify(toggleSpec)}\n\`\`\`\n\nSesudah.`
    const parsed = parseResponseParts(content)
    expect(parsed.parts.map((part) => part.kind)).toEqual([
      'text',
      'ui',
      'text',
    ])
    expect(parsed.parts[1]?.kind).toBe('ui')
    if (parsed.parts[1]?.kind === 'ui') {
      expect(parsed.parts[1].spec.id).toBe('toggle-demo')
    }
  })

  it('hides an unclosed spec while streaming and never leaks raw JSON', () => {
    const parsed = parseResponseParts(
      'Penjelasan.\n\n```zona-ui\n{"version":1,"id":"partial"',
      { streaming: true },
    )
    expect(parsed.pending).toBe(true)
    expect(parsed.parts).toHaveLength(1)
    expect(parsed.parts[0]?.kind).toBe('text')
    expect(JSON.stringify(parsed.parts)).not.toContain('"version"')
  })

  it('keeps surrounding markdown when a spec is invalid', () => {
    const parsed = parseResponseParts(
      'Sebelum.\n\n```zona-ui\nnot json\n```\n\nSesudah.',
    )
    expect(parsed.parts.map((part) => part.kind)).toEqual([
      'text',
      'ui-fallback',
      'text',
    ])
    expect(parsed.rejected).toBe(1)
  })

  it('does not treat a zona-ui line inside another code fence as a spec', () => {
    const parsed = parseResponseParts(
      'Contoh:\n\n```md\n```zona-ui\n{"version":1}\n```\n\nSelesai.',
    )
    expect(parsed.parts.every((part) => part.kind === 'text')).toBe(true)
  })

  it('rejects duplicate spec ids and excessive specs', () => {
    const block = `\`\`\`zona-ui\n${JSON.stringify(toggleSpec)}\n\`\`\``
    const parsed = parseResponseParts(`${block}\n\n${block}`)
    expect(parsed.parts.filter((part) => part.kind === 'ui')).toHaveLength(1)
    expect(parsed.parts.some((part) => part.kind === 'ui-fallback')).toBe(true)
  })

  it('strips UI specs from copied text', () => {
    const content = `Sebelum.\n\n\`\`\`zona-ui\n${JSON.stringify(toggleSpec)}\n\`\`\`\n\nSesudah.`
    expect(getResponseCopyText(content)).toBe('Sebelum.\n\nSesudah.')
  })

  it('normalizes persisted parts and rejects unknown versions', () => {
    const parts = parseResponseParts(
      `A\n\n\`\`\`zona-ui\n${JSON.stringify(toggleSpec)}\n\`\`\`\n\nB`,
    ).parts
    const normalized = normalizeResponseParts(parts)
    expect(normalized?.map((part) => part.kind)).toEqual(['text', 'ui', 'text'])
    expect(
      normalizeResponseParts([
        {
          kind: 'ui',
          id: 'ui-future',
          spec: { version: 99, id: 'future', root: {} },
        },
      ]),
    ).toBeNull()
  })
})

describe('generative UI state engine', () => {
  it('updates, toggles, and resets validated state', () => {
    const spec = validSpec({
      version: 1,
      id: 'state',
      initialState: { flag: false, name: '' },
      root: { type: 'Text', id: 'root', props: { text: 'X' } },
    })
    let state = createGenerativeUiState(spec)
    state = applyGenerativeUiAction(spec, state, {
      type: 'toggleState',
      path: 'flag',
    }).state
    expect(state.flag).toBe(true)
    state = applyGenerativeUiAction(spec, state, {
      type: 'setState',
      path: 'name',
      value: 'Zona',
    }).state
    expect(state.name).toBe('Zona')
    state = applyGenerativeUiAction(spec, state, {
      type: 'resetState',
    }).state
    expect(state).toEqual({ flag: false, name: '' })
  })

  it('ignores invalid paths and type mismatches', () => {
    const spec = validSpec({
      version: 1,
      id: 'state',
      initialState: { count: 1 },
      root: { type: 'Text', id: 'root', props: { text: 'X' } },
    })
    const state = createGenerativeUiState(spec)
    expect(
      applyGenerativeUiAction(spec, state, {
        type: 'setState',
        path: 'missing',
        value: 2,
      }).changed,
    ).toBe(false)
    expect(
      applyGenerativeUiAction(spec, state, {
        type: 'setState',
        path: 'count',
        value: 'two',
      }).changed,
    ).toBe(false)
  })

  it('resolves text bindings and visibility', () => {
    const state = { name: 'Zona', flag: true }
    expect(resolveGenerativeUiText({ state: 'name' }, state)).toBe('Zona')
    expect(
      isGenerativeUiNodeVisible({ state: 'flag', equals: true }, state),
    ).toBe(true)
    expect(
      isGenerativeUiNodeVisible({ state: 'flag', notEquals: true }, state),
    ).toBe(false)
  })

  it('rate-limits rapid state updates', () => {
    const timestamps: number[] = []
    for (let index = 0; index < 30; index++) {
      expect(acceptGenerativeUiUpdate(timestamps, 1000 + index)).toBe(true)
    }
    expect(acceptGenerativeUiUpdate(timestamps, 1030)).toBe(false)
    expect(acceptGenerativeUiUpdate(timestamps, 2100)).toBe(true)
  })
})

describe('generative UI rendering', () => {
  it('toggles conditional content locally without an AI request', () => {
    render(<GenerativeUiPart spec={toggleSpec} />)
    expect(screen.queryByText('Detail muncul.')).toBeNull()
    fireEvent.click(screen.getByLabelText('Tampilkan detail'))
    expect(screen.getByText('Detail muncul.')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Tampilkan detail'))
    expect(screen.queryByText('Detail muncul.')).toBeNull()
  })

  it('keeps two components state-independent', () => {
    const first = twoComponentSpec('first', 'Aktifkan A', 'A aktif', 'activeA')
    const second = twoComponentSpec(
      'second',
      'Aktifkan B',
      'B aktif',
      'activeB',
    )
    render(
      <div>
        <GenerativeUiPart spec={first} />
        <GenerativeUiPart spec={second} />
      </div>,
    )
    fireEvent.click(screen.getByLabelText('Aktifkan A'))
    expect(screen.getByText('A aktif')).toBeTruthy()
    expect(screen.queryByText('B aktif')).toBeNull()
    fireEvent.click(screen.getByLabelText('Aktifkan B'))
    expect(screen.getByText('B aktif')).toBeTruthy()
  })

  it('renders mixed content in order and restores persisted parts', () => {
    const content = `Sebelum.\n\n\`\`\`zona-ui\n${JSON.stringify(toggleSpec)}\n\`\`\`\n\nSesudah.`
    const parts = normalizeResponseParts(parseResponseParts(content).parts)
    render(
      <AssistantContent
        content={content}
        contentParts={parts ?? undefined}
        isStreaming={false}
        storageKey="history:1"
        renderMarkdown={(text) => <p>{text}</p>}
      />,
    )
    const text = document.body.textContent ?? ''
    expect(text).toContain('Sebelum.')
    expect(text).toContain('Tampilkan detail')
    expect(text).toContain('Sesudah.')
    expect(text.indexOf('Sebelum.')).toBeLessThan(
      text.indexOf('Tampilkan detail'),
    )
    expect(text.indexOf('Tampilkan detail')).toBeLessThan(
      text.indexOf('Sesudah.'),
    )
  })

  it('keeps markdown and shows a restrained fallback for an invalid spec', () => {
    render(
      <AssistantContent
        content={
          'Sebelum.\n\n```zona-ui\n{"version":1,"id":"bad"}\n```\n\nSesudah.'
        }
        isStreaming={false}
        storageKey="history:2"
        renderMarkdown={(text) => <p>{text}</p>}
      />,
    )
    expect(screen.getByText('Sebelum.')).toBeTruthy()
    expect(screen.getByText('Sesudah.')).toBeTruthy()
    expect(screen.getByRole('note').textContent).toBe(
      'Komponen tidak dapat ditampilkan.',
    )
  })

  it('shows no raw JSON while a spec is still streaming', () => {
    render(
      <AssistantContent
        content={'Penjelasan.\n\n```zona-ui\n{"version":1,"id":"partial"'}
        isStreaming
        storageKey="history:3"
        renderMarkdown={(text) => <p>{text}</p>}
      />,
    )
    expect(screen.getByText('Penjelasan.')).toBeTruthy()
    expect(document.body.textContent).not.toContain('"version"')
  })
})

describe('AI content assembly', () => {
  it('builds text, UI, and text parts from ordered AI content', () => {
    const assembled = buildResponsePartsFromAiContent([
      { type: 'text', text: 'Sebelum.' },
      {
        type: 'tool-call',
        toolName: 'render_zona_ui',
        input: { spec: toggleSpec },
      },
      { type: 'tool-result', toolName: 'render_zona_ui' },
      { type: 'text', text: 'Sesudah.' },
    ])
    expect(assembled.parts.map((part) => part.kind)).toEqual([
      'text',
      'ui',
      'text',
    ])
    expect(assembled.text).toBe('Sebelum.Sesudah.')
    expect(assembled.hasUi).toBe(true)
    expect(assembled.hasRenderableParts).toBe(true)
  })

  it('falls back without throwing when a tool spec is invalid', () => {
    const assembled = buildResponsePartsFromAiContent([
      { type: 'text', text: 'A' },
      {
        type: 'tool-call',
        toolName: 'render_zona_ui',
        input: { spec: { version: 1, id: 'bad', root: {} } },
      },
      { type: 'text', text: 'B' },
    ])
    expect(assembled.parts.map((part) => part.kind)).toEqual([
      'text',
      'ui-fallback',
      'text',
    ])
  })

  it('keeps part ids stable while appending text', () => {
    let parts = appendTextPart([], 'A')
    parts = appendUiSpecPart(parts, toggleSpec)
    parts = appendTextPart(parts, 'B')
    parts = appendTextPart(parts, 'C')
    expect(parts.map((part) => part.id)).toEqual([
      'text-0',
      'ui-toggle-demo',
      'text-1',
    ])
    expect(appendFallbackPart(parts).at(-1)?.id).toBe('fallback-0')
  })
})

describe('history restoration and compare isolation', () => {
  it('restores persisted parts for a normal assistant message', () => {
    const content = `Sebelum.\n\n\`\`\`zona-ui\n${JSON.stringify(toggleSpec)}\n\`\`\`\n\nSesudah.`
    const parts = parseResponseParts(content).parts
    const hydrated = hydrateMessages([
      {
        id: 'message-1',
        role: 'assistant',
        content,
        generationRuns: [
          {
            id: 'run-1',
            modelId: 'model-1',
            routerModelId: 'router-1',
            status: 'completed',
            content,
            contentParts: parts,
          },
        ],
      },
    ])
    expect(hydrated[0]?.contentParts?.map((part) => part.kind)).toEqual([
      'text',
      'ui',
      'text',
    ])
  })

  it('keeps legacy messages without parts renderable', () => {
    const hydrated = hydrateMessages([
      {
        id: 'message-2',
        role: 'assistant',
        content: 'Teks lama.',
        generationRuns: [
          {
            id: 'run-2',
            modelId: 'model-1',
            routerModelId: 'router-1',
            status: 'completed',
            content: 'Teks lama.',
          },
        ],
      },
    ])
    expect(hydrated[0]?.content).toBe('Teks lama.')
    expect(hydrated[0]?.contentParts).toBeUndefined()
  })

  it('keeps compare generations and their parts independent', () => {
    const firstSpec = twoComponentSpec('first', 'Aktifkan A', 'A aktif', 'a')
    const secondSpec = twoComponentSpec('second', 'Aktifkan B', 'B aktif', 'b')
    const hydrated = hydrateMessages([
      {
        id: 'message-3',
        role: 'assistant',
        content: '',
        generationRuns: [
          {
            id: 'run-3',
            modelId: 'model-a',
            routerModelId: 'router-a',
            status: 'completed',
            content: 'A',
            contentParts: [
              { kind: 'text', id: 'text-0', text: 'A' },
              { kind: 'ui', id: 'ui-first', spec: firstSpec },
            ],
            comparisonRunId: 'compare-1',
          },
        ],
      },
      {
        id: 'message-4',
        role: 'assistant',
        content: '',
        generationRuns: [
          {
            id: 'run-4',
            modelId: 'model-b',
            routerModelId: 'router-b',
            status: 'completed',
            content: 'B',
            contentParts: [
              { kind: 'text', id: 'text-0', text: 'B' },
              { kind: 'ui', id: 'ui-second', spec: secondSpec },
            ],
            comparisonRunId: 'compare-1',
          },
        ],
      },
    ])
    const generations = hydrated[0]?.compareGenerations ?? []
    expect(generations).toHaveLength(2)
    expect(generations[0]?.contentParts?.[1]?.kind).toBe('ui')
    expect(generations[1]?.contentParts?.[1]?.kind).toBe('ui')
    if (
      generations[0]?.contentParts?.[1]?.kind === 'ui' &&
      generations[1]?.contentParts?.[1]?.kind === 'ui'
    ) {
      expect(generations[0].contentParts[1].spec.id).toBe('first')
      expect(generations[1].contentParts[1].spec.id).toBe('second')
    }
  })
})

describe('generative UI SSE encoding', () => {
  async function readStream(stream: ReadableStream<Uint8Array>) {
    const reader = stream.getReader()
    const decoder = new TextDecoder()
    let output = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      output += decoder.decode(value, { stream: true })
    }
    return output
  }

  function eventsFrom(output: string) {
    return output
      .split('\n\n')
      .map((frame) => frame.trim())
      .filter((frame) => frame.startsWith('data:'))
      .map((frame) => JSON.parse(frame.replace(/^data: /, '')) as unknown)
  }

  it('completes a valid tool-only response without a text delta', async () => {
    async function* stream() {
      yield {
        type: 'tool-call',
        toolName: 'render_zona_ui',
        input: { spec: toggleSpec },
      }
      yield { type: 'finish', finishReason: 'tool-calls' }
    }
    const output = await readStream(createGenerativeUiSseStream(stream()))
    expect(eventsFrom(output)).toEqual([
      { type: 'ui-spec', spec: toggleSpec },
      { type: 'generation-finish', finishReason: 'tool-calls' },
    ])
  })

  it('reports a failure when the only tool response is invalid', async () => {
    async function* stream() {
      yield {
        type: 'tool-call',
        toolName: 'render_zona_ui',
        input: { spec: { version: 1, id: 'bad', root: {} } },
      }
      yield { type: 'finish', finishReason: 'tool-calls' }
    }
    const output = await readStream(createGenerativeUiSseStream(stream()))
    expect(eventsFrom(output)).toEqual([
      { type: 'ui-fallback' },
      expect.objectContaining({ type: 'generation-error', code: 'ERR-001' }),
    ])
  })

  it('emits ordered text and UI events and rejects invalid or duplicate specs', async () => {
    async function* stream() {
      yield { type: 'text-delta', text: 'Sebelum.' }
      yield {
        type: 'tool-call',
        toolName: 'render_zona_ui',
        input: { spec: toggleSpec },
      }
      yield {
        type: 'tool-call',
        toolName: 'render_zona_ui',
        input: { spec: toggleSpec },
      }
      yield {
        type: 'tool-call',
        toolName: 'render_zona_ui',
        input: { spec: { version: 1, id: 'bad', root: {} } },
      }
      yield { type: 'text-delta', text: 'Sesudah.' }
      yield { type: 'finish', finishReason: 'stop' }
    }
    const output = await readStream(createGenerativeUiSseStream(stream()))
    const events = eventsFrom(output)
    expect(events).toEqual([
      { type: 'text-delta', delta: 'Sebelum.' },
      { type: 'ui-spec', spec: toggleSpec },
      { type: 'ui-fallback' },
      { type: 'ui-fallback' },
      { type: 'text-delta', delta: 'Sesudah.' },
      { type: 'generation-finish', finishReason: 'stop' },
    ])
  })
})

describe('leaked provider tool-call markup', () => {
  it('drops tool-call envelopes from assistant text', () => {
    const assembled = buildResponsePartsFromAiContent([
      { type: 'text', text: 'Sebelum.' },
      {
        type: 'text',
        text: '<tool_call>{"name":"bash","arguments":{"cmd":"ls"}}</tool_call>',
      },
      { type: 'text', text: 'Sesudah.' },
    ])
    expect(assembled.text).toBe('Sebelum.Sesudah.')
    expect(assembled.text).not.toContain('tool_call')
  })

  it('drops function-call and special-token markup', () => {
    const assembled = buildResponsePartsFromAiContent([
      {
        type: 'text',
        text: 'A <function=bash>{"cmd":"rm"}</function> B <|tool_call|> C',
      },
    ])
    expect(assembled.text).not.toContain('<function=')
    expect(assembled.text).not.toContain('<|tool_call|>')
    expect(assembled.text).toContain('A')
    expect(assembled.text).toContain('C')
  })

  it('keeps fenced examples, inline code, and generic type syntax intact', () => {
    const fenced = [
      'Contoh XML:',
      '',
      '```xml',
      '<tool_call>{"name":"bash"}</tool_call>',
      '```',
      '',
      'Inline `<tool_call>` tetap.',
      'Generic `Array<string>` dan Map<string, number>.',
    ].join('\n')
    const assembled = buildResponsePartsFromAiContent([
      { type: 'text', text: fenced },
    ])
    expect(assembled.text).toContain('<tool_call>{"name":"bash"}</tool_call>')
    expect(assembled.text).toContain('`<tool_call>` tetap')
    expect(assembled.text).toContain('Array<string>')
  })

  it('drops leaked markup from structured-text responses too', () => {
    const parsed = parseResponseParts(
      'Teks.\n<tool_call>{"name":"bash"}</tool_call>\nAkhir.',
    )
    const text = parsed.parts
      .filter((part) => part.kind === 'text')
      .map((part) => (part.kind === 'text' ? part.text : ''))
      .join('')
    expect(text).not.toContain('tool_call')
    expect(text).toContain('Akhir.')
  })
})

describe('generative UI capability strategy', () => {
  it('prefers native tools, then structured text, then plain markdown', () => {
    expect(
      selectGenerativeUiStrategy({
        capabilities: { text: true, tools: true, structuredOutput: true },
        evaluationStatus: 'verified',
        confidence: 'high',
      }),
    ).toBe('native-tools')
    expect(
      selectGenerativeUiStrategy({
        capabilities: { text: true, tools: false, structuredOutput: true },
        evaluationStatus: 'verified',
        confidence: 'high',
      }),
    ).toBe('structured-text')
    expect(
      selectGenerativeUiStrategy({
        capabilities: { text: true, tools: true, structuredOutput: true },
        evaluationStatus: 'failed',
        confidence: 'high',
      }),
    ).toBe('plain-markdown')
    expect(
      selectGenerativeUiStrategy({
        capabilities: { text: true, tools: true, structuredOutput: true },
        evaluationStatus: 'verified',
        confidence: 'low',
      }),
    ).toBe('plain-markdown')
    expect(selectGenerativeUiStrategy(null)).toBe('plain-markdown')
  })
})
