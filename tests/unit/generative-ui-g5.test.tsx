import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { CompareGrid } from '../../src/components/chat/CompareGrid'
import { GenerativeUiPart } from '../../src/components/chat/generative-ui/GenerativeUiPart'
import { VisualizationPart } from '../../src/components/chat/generative-ui/visual/VisualizationPart'
import { buildSystemPrompt } from '../../src/lib/ai/system-prompt'
import { COMPARE_GRID_CLASS } from '../../src/lib/chat/compare-card-width'
import { selectGenerativeUiStrategy } from '../../src/lib/generative-ui/capability'
import { parseResponseParts } from '../../src/lib/generative-ui/parts'
import {
  getPresentationPolicy,
  resolvePreviewViewport,
} from '../../src/lib/generative-ui/presentation'
import {
  type GenerativeUiSpec,
  validateGenerativeUiSpec,
} from '../../src/lib/generative-ui/schema'
import {
  type VisualizationSpec,
  validateVisualizationSpec,
} from '../../src/lib/generative-ui/visual-schema'

afterEach(cleanup)

function validSpec(raw: unknown): GenerativeUiSpec {
  const result = validateGenerativeUiSpec(raw)
  if (!result.ok) throw new Error(`Expected valid spec: ${result.reason}`)
  return result.spec
}

function validVisual(raw: unknown): VisualizationSpec {
  const result = validateVisualizationSpec(raw)
  if (!result.ok) throw new Error(`Expected valid visual: ${result.reason}`)
  return result.spec
}

const calculatorSpec = validSpec({
  version: 1,
  id: 'g5-calculator',
  initialState: { price: 100 },
  derived: {
    totalText: {
      type: 'format',
      value: { type: 'ref', key: 'price' },
      formatStyle: 'currency',
      currency: 'IDR',
    },
  },
  root: {
    type: 'Stack',
    id: 'root',
    children: [
      {
        type: 'NumericInput',
        id: 'price',
        props: { label: 'Harga', bind: 'price', min: 0, max: 10000 },
      },
      {
        type: 'Metric',
        id: 'total',
        props: { label: 'Total', value: { derived: 'totalText' } },
      },
    ],
  },
})

const quizSpec = validSpec({
  version: 1,
  id: 'g5-quiz',
  root: {
    type: 'Quiz',
    id: 'quiz',
    props: {
      questions: [
        {
          id: 'q1',
          prompt: 'Pertanyaan pertama?',
          type: 'single',
          options: [
            { id: 'a', label: 'Jawaban A' },
            { id: 'b', label: 'Jawaban B' },
          ],
          correct: ['a'],
        },
        {
          id: 'q2',
          prompt: 'Pertanyaan kedua?',
          type: 'single',
          options: [
            { id: 'a', label: 'Pilihan A' },
            { id: 'b', label: 'Pilihan B' },
          ],
          correct: ['b'],
        },
      ],
    },
  },
})

const previewSpec = validSpec({
  version: 1,
  id: 'g5-preview',
  initialState: { tab: 'home' },
  root: {
    type: 'Container',
    id: 'preview',
    props: { viewport: 'desktop', background: 'paper' },
    children: [
      {
        type: 'Tabs',
        id: 'tabs',
        props: { bind: 'tab' },
        children: [
          {
            type: 'Tab',
            id: 'tab-home',
            props: { label: 'Home', value: 'home' },
            children: [
              { type: 'Text', id: 'home-text', props: { text: 'Beranda' } },
            ],
          },
          {
            type: 'Tab',
            id: 'tab-pricing',
            props: { label: 'Pricing', value: 'pricing' },
            children: [
              {
                type: 'Text',
                id: 'pricing-text',
                props: { text: 'Harga' },
              },
            ],
          },
        ],
      },
    ],
  },
})

const diagramVisual = validVisual({
  version: 1,
  id: 'g5-diagram',
  kind: 'diagram',
  title: 'Alur G5',
  diagram: {
    type: 'flow',
    nodes: [
      { id: 'a', label: 'Client' },
      { id: 'b', label: 'Server' },
    ],
    edges: [{ from: 'a', to: 'b', label: 'request' }],
  },
})

const animationVisual = validVisual({
  version: 1,
  id: 'g5-animation',
  kind: 'animation',
  title: 'Animasi G5',
  animation: {
    durationMs: 400,
    svg: {
      viewBox: [200, 100],
      elements: [
        {
          type: 'rect',
          id: 'a',
          props: { x: 10, y: 10, width: 40, height: 40, fill: '#e6f3fe' },
        },
        {
          type: 'rect',
          id: 'b',
          props: { x: 80, y: 10, width: 40, height: 40, fill: '#e6f3fe' },
        },
      ],
    },
    steps: [
      { id: 'one', label: 'Satu', active: ['a'] },
      { id: 'two', label: 'Dua', active: ['b'] },
    ],
  },
})

describe('adaptive presentation policy', () => {
  it('selects compact mode and expansion per visualization type', () => {
    const calcNarrow = getPresentationPolicy({
      kind: 'ui',
      spec: calculatorSpec,
      width: 500,
    })
    expect(calcNarrow.mode).toBe('compact')
    expect(calcNarrow.canExpand).toBe(true)
    const calcWide = getPresentationPolicy({
      kind: 'ui',
      spec: calculatorSpec,
      width: 720,
    })
    expect(calcWide.mode).toBe('inline')
    const diagramNarrow = getPresentationPolicy({
      kind: 'visual',
      spec: diagramVisual,
      width: 520,
    })
    expect(diagramNarrow.mode).toBe('compact')
    expect(diagramNarrow.canExpand).toBe(true)
    expect(diagramNarrow.zoomable).toBe(true)
    const diagramWide = getPresentationPolicy({
      kind: 'visual',
      spec: diagramVisual,
      width: 900,
    })
    expect(diagramWide.mode).toBe('inline')
    const previewNarrow = getPresentationPolicy({
      kind: 'ui',
      spec: previewSpec,
      width: 520,
    })
    expect(previewNarrow.mode).toBe('compact')
    expect(previewNarrow.viewportSelectable).toBe(true)
  })

  it('resolves preview viewports and rejects unsafe dimensions', () => {
    expect(resolvePreviewViewport('desktop').width).toBe(1200)
    expect(resolvePreviewViewport('tablet').width).toBe(768)
    expect(resolvePreviewViewport('mobile').width).toBe(390)
    expect(
      validateGenerativeUiSpec({
        version: 1,
        id: 'bad-viewport',
        root: {
          type: 'Container',
          id: 'container',
          props: { viewport: { width: 100 } },
        },
      }).ok,
    ).toBe(false)
    expect(
      validateGenerativeUiSpec({
        version: 1,
        id: 'bad-height',
        root: {
          type: 'Container',
          id: 'container',
          props: { viewport: { width: 800, height: 5000 } },
        },
      }).ok,
    ).toBe(false)
  })
})

describe('expanded viewer and state preservation', () => {
  it('keeps quiz progress across expand and close', () => {
    render(<GenerativeUiPart spec={quizSpec} />)
    fireEvent.click(screen.getByRole('radio', { name: 'Jawaban A' }))
    expect(screen.getByText('Jawaban benar.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Perbesar' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText('Jawaban benar.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('Jawaban benar.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Berikutnya' }))
    expect(screen.getByText('Pertanyaan kedua?')).toBeTruthy()
  })

  it('keeps calculator inputs and derived results across expand', () => {
    render(<GenerativeUiPart spec={calculatorSpec} />)
    fireEvent.change(screen.getByLabelText('Harga'), {
      target: { value: '250' },
    })
    expect(document.body.textContent).toContain('250')
    fireEvent.click(screen.getByRole('button', { name: 'Perbesar' }))
    expect((screen.getByLabelText('Harga') as HTMLInputElement).value).toBe(
      '250',
    )
    expect(document.body.textContent).toContain('250')
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }))
    expect(document.body.textContent).toContain('250')
  })

  it('keeps animation step and single controls across expand', () => {
    render(<VisualizationPart spec={animationVisual} storageKey="g5" />)
    fireEvent.click(screen.getByRole('button', { name: 'Berikutnya' }))
    expect(screen.getByText(/Langkah\s*2\/2/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Perbesar' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText(/Langkah\s*2\/2/)).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Berikutnya' })).toHaveLength(
      1,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }))
    expect(screen.getByText(/Langkah\s*2\/2/)).toBeTruthy()
  })

  it('restores focus, closes on Escape, and supports zoom controls', () => {
    render(<VisualizationPart spec={diagramVisual} storageKey="focus" />)
    const trigger = screen.getByRole('button', { name: 'Perbesar' })
    trigger.focus()
    fireEvent.click(trigger)
    const dialog = screen.getByRole('dialog')
    expect(document.activeElement).toBe(dialog)
    const zoomLabel = screen.getByText('100%')
    fireEvent.click(screen.getByRole('button', { name: 'Perbesar' }))
    expect(zoomLabel.textContent).not.toBe('100%')
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('portals the expanded viewer out of a content-visibility-contained message row', () => {
    render(
      <div className="message-row-contain" data-testid="message-row-contain">
        <GenerativeUiPart spec={quizSpec} modelLabel="Model" />
      </div>,
    )
    const row = screen.getByTestId('message-row-contain')
    const trigger = screen.getByRole('button', { name: 'Perbesar' })
    expect(row.contains(trigger)).toBe(true)

    fireEvent.click(trigger)
    const dialog = screen.getByRole('dialog')
    expect(row.contains(dialog)).toBe(false)
    expect(document.body.contains(dialog)).toBe(true)
    let ancestor: HTMLElement | null = dialog
    let reachedBody = false
    while (ancestor) {
      expect(ancestor.classList.contains('message-row-contain')).toBe(false)
      if (ancestor === document.body) reachedBody = true
      ancestor = ancestor.parentElement
    }
    expect(reachedBody).toBe(true)

    fireEvent.click(screen.getByRole('radio', { name: 'Jawaban A' }))
    expect(screen.getByText('Jawaban benar.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(row.contains(screen.getByRole('button', { name: 'Perbesar' }))).toBe(
      true,
    )
    expect(screen.getByText('Jawaban benar.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Perbesar' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText('Jawaban benar.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }))
    expect(row.contains(screen.getByText('Jawaban benar.'))).toBe(true)
  })

  it('shows model identity in the expanded header', () => {
    render(
      <VisualizationPart
        spec={diagramVisual}
        storageKey="label"
        modelLabel="Model"
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Perbesar' }))
    expect(screen.getByText('Dari Model')).toBeTruthy()
  })
})

describe('virtual preview viewport', () => {
  it('renders at the logical viewport and switches viewport without losing tab state', () => {
    render(<GenerativeUiPart spec={previewSpec} />)
    const outer = document.querySelector<HTMLElement>(
      '[data-preview-viewport="desktop"]',
    )
    expect(outer).toBeTruthy()
    expect(outer?.firstElementChild).toHaveProperty('style.width', '1200px')
    fireEvent.click(screen.getByRole('tab', { name: 'Pricing' }))
    expect(screen.getByText('Harga')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Perbesar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mobile' }))
    const mobile = document.querySelector<HTMLElement>(
      '[data-preview-viewport="mobile"]',
    )
    expect(mobile?.firstElementChild).toHaveProperty('style.width', '390px')
    expect(screen.getByText('Harga')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Tutup' }))
    expect(screen.getByText('Harga')).toBeTruthy()
  })
})

describe('compare layout and capability evidence', () => {
  it('uses a readable minimum column width, natural heights, and region scrolling', () => {
    expect(COMPARE_GRID_CLASS).toContain(
      'md:grid-cols-[repeat(2,minmax(520px,1fr))]',
    )
    expect(COMPARE_GRID_CLASS).toContain('items-start')
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    render(
      <QueryClientProvider client={queryClient}>
        <CompareGrid
          generations={[
            {
              id: 'g1',
              modelId: 'gh/gpt-4.1',
              status: 'completed',
              content: 'A',
            },
            {
              id: 'g2',
              modelId: 'gh/gpt-4o',
              status: 'completed',
              content: 'B',
            },
          ]}
        />
      </QueryClientProvider>,
    )
    const grid = screen.getByTestId('compare-grid')
    expect(grid.parentElement?.className).toContain('overflow-x-auto')
    const columns = screen.getAllByTestId('model-column')
    for (const column of columns) {
      expect(column.className).not.toContain('h-full')
    }
  })

  it('follows canonical capability metadata without model-id overrides', () => {
    const evidenceBase = {
      capabilities: { text: true, tools: false, structuredOutput: false },
      evaluationStatus: 'verified' as const,
      confidence: 'medium' as const,
    }
    expect(
      selectGenerativeUiStrategy({
        ...evidenceBase,
        modelId: 'cx/gpt-6.2-sol',
      }),
    ).toBe('plain-markdown')
    expect(
      selectGenerativeUiStrategy({
        ...evidenceBase,
        modelId: 'gcli/grok-4.7',
        capabilities: { text: true, tools: true, structuredOutput: false },
      }),
    ).toBe('native-tools')
    expect(
      selectGenerativeUiStrategy({
        capabilities: { text: true, tools: true, structuredOutput: false },
        evaluationStatus: 'pending',
        confidence: 'low',
        modelId: 'custom/admin-configured',
      }),
    ).toBe('native-tools')
    expect(
      selectGenerativeUiStrategy({
        ...evidenceBase,
        modelId: 'unknown/model',
      }),
    ).toBe('plain-markdown')
    expect(
      selectGenerativeUiStrategy({
        capabilities: { text: true, tools: true, structuredOutput: false },
        evaluationStatus: 'failed',
        confidence: 'high',
        modelId: 'gh/gpt-4.1',
      }),
    ).toBe('plain-markdown')
  })
})

describe('prompt budget and fallback boundaries', () => {
  it('keeps visualization instructions out of plain Markdown prompts', () => {
    const plain = buildSystemPrompt({
      skillId: 'none',
      generativeUi: 'plain-markdown',
    })
    expect(plain).not.toContain('render_zona_ui')
    expect(plain).not.toContain('render_zona_visual')
    expect(plain).not.toContain('Advanced visualizations')
    const native = buildSystemPrompt({
      skillId: 'none',
      generativeUi: 'native-tools',
    })
    expect(native).toContain('render_zona_ui')
    expect(native).toContain('render_zona_visual')
    expect(native.length).toBeLessThan(40_000)
    const structured = buildSystemPrompt({
      skillId: 'none',
      generativeUi: 'structured-text',
    })
    expect(structured).toContain('zona-ui')
    expect(structured).toContain('zona-visual')
    expect(structured).not.toContain('render_zona_ui')
  })

  it('does not render unsupported HTML fences', () => {
    const parsed = parseResponseParts(
      'Sebelum.\n\n```zona-html\n<div>preview</div>\n```\n\nSesudah.',
    )
    expect(parsed.parts.every((part) => part.kind === 'text')).toBe(true)
    expect(document.querySelector('iframe')).toBeNull()
  })
})
