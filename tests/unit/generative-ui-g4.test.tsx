import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { AssistantContent } from '../../src/components/chat/AssistantContent'
import { GenerativeUiPart } from '../../src/components/chat/generative-ui/GenerativeUiPart'
import { VisualizationPart } from '../../src/components/chat/generative-ui/visual/VisualizationPart'
import { buildResponsePartsFromAiContent } from '../../src/lib/generative-ui/ai-content'
import {
  createAnimationState,
  nextAnimationStep,
  previousAnimationStep,
  resetAnimation,
  resolveAnimationFrame,
} from '../../src/lib/generative-ui/animation'
import {
  calcExpressionSchema,
  evaluateCalcExpression,
} from '../../src/lib/generative-ui/calc'
import {
  computeFlowLayers,
  layoutDiagram,
  wrapDiagramLabel,
} from '../../src/lib/generative-ui/diagram'
import {
  normalizeResponseParts,
  parseResponseParts,
} from '../../src/lib/generative-ui/parts'
import {
  type GenerativeUiSpec,
  validateGenerativeUiSpec,
} from '../../src/lib/generative-ui/schema'
import { createGenerativeUiSseStream } from '../../src/lib/generative-ui/sse'
import {
  type SvgDocument,
  validateSvgDocument,
} from '../../src/lib/generative-ui/svg'
import { buildVisualizationGuide } from '../../src/lib/generative-ui/visual-prompt'
import {
  type VisualizationSpec,
  validateVisualizationSpec,
} from '../../src/lib/generative-ui/visual-schema'
import { readVisualizationToolSpec } from '../../src/lib/generative-ui/visual-tool'
import { hydrateMessages } from '../../src/lib/utils/conversation-hydration'

afterEach(cleanup)

function validVisual(raw: unknown): VisualizationSpec {
  const result = validateVisualizationSpec(raw)
  if (!result.ok) throw new Error(`Expected valid visual: ${result.reason}`)
  return result.spec
}

function validSpec(raw: unknown): GenerativeUiSpec {
  const result = validateGenerativeUiSpec(raw)
  if (!result.ok) throw new Error(`Expected valid spec: ${result.reason}`)
  return result.spec
}

function visualRejection(raw: unknown): string {
  const result = validateVisualizationSpec(raw)
  if (result.ok) throw new Error('Expected visual to be rejected')
  return result.reason
}

const safeSvg: SvgDocument = {
  viewBox: [320, 160],
  title: 'Alur permintaan',
  description: 'Diagram konseptual.',
  elements: [
    {
      type: 'defs',
      children: [
        {
          type: 'marker',
          props: {
            id: 'arrow',
            markerWidth: 8,
            markerHeight: 8,
            refX: 7,
            refY: 4,
            orient: 'auto',
          },
          children: [
            {
              type: 'path',
              props: { d: 'M 0 0 L 8 4 L 0 8 z', fill: '#757575' },
            },
          ],
        },
        {
          type: 'linearGradient',
          props: { id: 'fade', x1: 0, y1: 0, x2: 0, y2: 1 },
          children: [
            { type: 'stop', props: { offset: 0, stopColor: '#0075de' } },
            { type: 'stop', props: { offset: 100, stopColor: '#62aef0' } },
          ],
        },
      ],
    },
    {
      type: 'rect',
      id: 'box',
      props: {
        x: 20,
        y: 20,
        width: 120,
        height: 48,
        rx: 8,
        fill: 'url(#fade)',
        stroke: '#0075de',
      },
    },
    {
      type: 'text',
      props: {
        x: 80,
        y: 48,
        content: 'Browser',
        textAnchor: 'middle',
        fontSize: 12,
        fill: 'currentColor',
      },
    },
    {
      type: 'line',
      props: {
        x1: 140,
        y1: 44,
        x2: 240,
        y2: 44,
        stroke: '#757575',
        markerEnd: '#arrow',
      },
    },
  ],
}

const svgVisual = validVisual({
  version: 1,
  id: 'request-flow',
  kind: 'svg',
  title: 'Alur permintaan',
  svg: safeSvg,
})

const flowDiagram = {
  type: 'flow' as const,
  direction: 'LR' as const,
  nodes: [
    { id: 'client', label: 'Browser', tone: 'blue' as const },
    { id: 'edge', label: 'Cloudflare', tone: 'marigold' as const },
    { id: 'app', label: 'App server', tone: 'success' as const },
    {
      id: 'gateway',
      label: 'AI gateway',
      shape: 'cylinder' as const,
      tone: 'coral' as const,
    },
  ],
  edges: [
    { from: 'client', to: 'edge', label: 'HTTPS' },
    { from: 'edge', to: 'app' },
    { from: 'app', to: 'gateway', label: 'stream' },
  ],
}

const diagramVisual = validVisual({
  version: 1,
  id: 'architecture',
  kind: 'diagram',
  title: 'Arsitektur permintaan',
  diagram: flowDiagram,
})

const sequenceVisual = validVisual({
  version: 1,
  id: 'stream-lifecycle',
  kind: 'diagram',
  title: 'Siklus streaming',
  diagram: {
    type: 'sequence',
    nodes: [
      { id: 'browser', label: 'Browser' },
      { id: 'app', label: 'App server' },
      { id: 'model', label: 'Model provider' },
    ],
    edges: [
      { from: 'browser', to: 'app', label: 'POST /chat', variant: 'sync' },
      { from: 'app', to: 'model', label: 'stream request', variant: 'async' },
      { from: 'model', to: 'app', label: 'token deltas', variant: 'return' },
      { from: 'app', to: 'browser', label: 'SSE', variant: 'return' },
    ],
  },
})

const erVisual = validVisual({
  version: 1,
  id: 'database',
  kind: 'diagram',
  title: 'Relasi data',
  diagram: {
    type: 'er',
    nodes: [
      {
        id: 'users',
        label: 'users',
        fields: ['id uuid', 'email text'],
        shape: 'entity',
      },
      {
        id: 'runs',
        label: 'generation_runs',
        fields: ['id uuid', 'user_id uuid', 'status text'],
        shape: 'entity',
      },
    ],
    edges: [{ from: 'users', to: 'runs', label: '1..n' }],
  },
})

const animationVisual = validVisual({
  version: 1,
  id: 'binary-search',
  kind: 'animation',
  title: 'Binary search',
  animation: {
    durationMs: 400,
    svg: {
      viewBox: [360, 140],
      elements: [
        ...[0, 1, 2, 3, 4, 5].map((index) => ({
          type: 'rect' as const,
          id: `cell-${index}`,
          props: {
            x: 20 + index * 52,
            y: 40,
            width: 44,
            height: 44,
            rx: 4,
            fill: '#e6f3fe',
            stroke: '#0075de',
          },
        })),
        {
          type: 'text',
          props: {
            x: 180,
            y: 120,
            content: 'Cari nilai 5',
            textAnchor: 'middle',
            fill: 'currentColor',
          },
        },
      ],
    },
    steps: [
      { id: 'start', label: 'Rentang awal', active: ['cell-0', 'cell-5'] },
      { id: 'middle', label: 'Titik tengah', active: ['cell-2'] },
      {
        id: 'found',
        label: 'Ditemukan',
        active: ['cell-2'],
        overrides: { 'cell-2': { fill: '#10b981' } },
      },
    ],
  },
})

const interactiveTriangle = validSpec({
  version: 1,
  id: 'triangle',
  initialState: { base: 120, height: 80 },
  derived: {
    area: {
      type: 'binary',
      op: 'div',
      left: {
        type: 'binary',
        op: 'mul',
        left: { type: 'ref', key: 'base' },
        right: { type: 'ref', key: 'height' },
      },
      right: { type: 'literal', value: 2 },
    },
    areaText: {
      type: 'format',
      value: { type: 'ref', key: 'area' },
      formatStyle: 'number',
      digits: 0,
    },
  },
  root: {
    type: 'Stack',
    id: 'root',
    props: { gap: 'md' },
    children: [
      {
        type: 'NumericInput',
        id: 'base-input',
        props: { label: 'Alas', bind: 'base', min: 20, max: 220 },
      },
      {
        type: 'NumericInput',
        id: 'height-input',
        props: { label: 'Tinggi', bind: 'height', min: 20, max: 160 },
      },
      {
        type: 'Svg',
        id: 'triangle-svg',
        props: {
          viewBox: [300, 200],
          elements: [
            {
              type: 'polygon',
              props: {
                points: '20,180 20,180 20,180',
                fill: '#e6f3fe',
                stroke: '#0075de',
              },
            },
            {
              type: 'line',
              props: {
                x1: 20,
                y1: 180,
                x2: { state: 'base' },
                y2: 180,
                stroke: '#0075de',
                strokeWidth: 2,
              },
            },
            {
              type: 'line',
              props: {
                x1: { state: 'base' },
                y1: 180,
                x2: { state: 'base' },
                y2: { state: 'height' },
                stroke: '#0075de',
                strokeWidth: 2,
              },
            },
            {
              type: 'line',
              props: {
                x1: 20,
                y1: 180,
                x2: { state: 'base' },
                y2: { state: 'height' },
                stroke: '#f64932',
                strokeWidth: 2,
              },
            },
          ],
        },
      },
      {
        type: 'Metric',
        id: 'area-metric',
        props: { label: 'Luas', value: { derived: 'areaText' } },
      },
    ],
  },
})

const quadraticPlot = validSpec({
  version: 1,
  id: 'quadratic',
  initialState: { a: 1, b: 0, c: 0 },
  root: {
    type: 'Stack',
    id: 'root',
    children: [
      {
        type: 'NumericInput',
        id: 'a-input',
        props: { label: 'Koefisien a', bind: 'a', min: -3, max: 3, step: 0.5 },
      },
      {
        type: 'Text',
        id: 'a-value',
        props: { text: { state: 'a' } },
      },
      {
        type: 'Plot',
        id: 'quadratic-plot',
        props: {
          expression: {
            type: 'binary',
            op: 'add',
            left: {
              type: 'binary',
              op: 'add',
              left: {
                type: 'binary',
                op: 'mul',
                left: { type: 'ref', key: 'a' },
                right: {
                  type: 'binary',
                  op: 'pow',
                  left: { type: 'ref', key: 'x' },
                  right: { type: 'literal', value: 2 },
                },
              },
              right: {
                type: 'binary',
                op: 'mul',
                left: { type: 'ref', key: 'b' },
                right: { type: 'ref', key: 'x' },
              },
            },
            right: { type: 'ref', key: 'c' },
          },
          xMin: -4,
          xMax: 4,
          samples: 80,
          title: 'Fungsi kuadrat',
          xLabel: 'x',
          yLabel: 'y',
          height: 220,
        },
      },
    ],
  },
})

describe('declarative SVG validation', () => {
  it('accepts safe shapes, text, defs, gradients, and internal refs', () => {
    expect(validateSvgDocument(safeSvg).ok).toBe(true)
    expect(svgVisual.kind).toBe('svg')
  })

  it('rejects unsafe elements, props, colors, and external refs', () => {
    const base = { viewBox: [200, 100] as [number, number] }
    const cases: Array<{ elements: unknown[]; reason: string }> = [
      { elements: [{ type: 'script' }], reason: 'svg-unsupported-element' },
      {
        elements: [{ type: 'foreignObject' }],
        reason: 'svg-unsupported-element',
      },
      { elements: [{ type: 'image' }], reason: 'svg-unsupported-element' },
      {
        elements: [
          { type: 'rect', props: { width: 10, height: 10, href: 'https://x' } },
        ],
        reason: 'svg-unsupported-prop',
      },
      {
        elements: [
          {
            type: 'rect',
            props: { width: 10, height: 10, onClick: 'alert(1)' },
          },
        ],
        reason: 'svg-unsupported-prop',
      },
      {
        elements: [
          {
            type: 'rect',
            props: { width: 10, height: 10, fill: 'url(https://x)' },
          },
        ],
        reason: 'svg-unsafe-color',
      },
      {
        elements: [
          {
            type: 'line',
            props: { x1: 0, y1: 0, x2: 10, y2: 10, markerEnd: '#missing' },
          },
        ],
        reason: 'svg-missing-ref',
      },
      {
        elements: [
          { type: 'rect', props: { id: 'same', width: 10, height: 10 } },
          { type: 'rect', props: { id: 'same', width: 10, height: 10 } },
        ],
        reason: 'svg-duplicate-id',
      },
      {
        elements: [{ type: 'path', props: { d: 'M 0 0 <script>' } }],
        reason: 'svg-invalid-path',
      },
    ]
    for (const entry of cases) {
      const result = validateSvgDocument({
        ...base,
        elements: entry.elements as SvgDocument['elements'],
      })
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.reason).toBe(entry.reason)
    }
  })

  it('rejects excessive element counts, nesting, and bad view boxes', () => {
    expect(
      validateVisualizationSpec({
        version: 1,
        id: 'too-many',
        kind: 'svg',
        svg: {
          viewBox: [100, 100],
          elements: Array.from({ length: 201 }, () => ({
            type: 'rect',
            props: { width: 1, height: 1 },
          })),
        },
      }).ok,
    ).toBe(false)
    let node: unknown = { type: 'rect', props: { width: 1, height: 1 } }
    for (let depth = 0; depth < 14; depth++) {
      node = { type: 'g', children: [node] }
    }
    expect(
      validateVisualizationSpec({
        version: 1,
        id: 'too-deep',
        kind: 'svg',
        svg: { viewBox: [100, 100], elements: [node] },
      }).ok,
    ).toBe(false)
    expect(
      validateVisualizationSpec({
        version: 1,
        id: 'bad-viewbox',
        kind: 'svg',
        svg: { viewBox: [0, 100], elements: [{ type: 'rect' }] },
      }).ok,
    ).toBe(false)
  })

  it('rejects state bindings with the wrong type or unknown keys', () => {
    const svgNode = {
      type: 'Svg' as const,
      id: 'svg',
      props: {
        viewBox: [100, 100] as [number, number],
        elements: [
          {
            type: 'rect' as const,
            props: { width: { state: 'label' }, height: 10 },
          },
        ],
      },
    }
    expect(
      validateGenerativeUiSpec({
        version: 1,
        id: 'bad',
        initialState: { label: 'wide' },
        root: svgNode,
      }).ok,
    ).toBe(false)
    expect(
      validateGenerativeUiSpec({
        version: 1,
        id: 'bad',
        initialState: { width: 10 },
        root: {
          type: 'Svg',
          id: 'svg',
          props: {
            viewBox: [100, 100],
            elements: [
              {
                type: 'rect',
                props: { width: { state: 'missing' }, height: 10 },
              },
            ],
          },
        },
      }).ok,
    ).toBe(false)
  })
})

describe('structured diagrams', () => {
  it('validates flow, sequence, and entity diagrams', () => {
    expect(flowDiagram.nodes).toHaveLength(4)
    expect(sequenceVisual.kind).toBe('diagram')
    expect(erVisual.kind).toBe('diagram')
    expect(
      visualRejection({
        version: 1,
        id: 'bad',
        kind: 'diagram',
        diagram: {
          type: 'flow',
          nodes: [{ id: 'a', label: 'A' }],
          edges: [{ from: 'a', to: 'missing' }],
        },
      }),
    ).toBe('unknown-diagram-edge')
    expect(
      visualRejection({
        version: 1,
        id: 'bad',
        kind: 'diagram',
        diagram: {
          type: 'sequence',
          nodes: [{ id: 'a', label: 'A' }],
          edges: [],
        },
      }),
    ).toBe('sequence-messages-required')
    expect(
      visualRejection({
        version: 1,
        id: 'bad',
        kind: 'diagram',
        diagram: {
          type: 'er',
          nodes: [{ id: 'a', label: 'A' }],
          edges: [],
        },
      }),
    ).toBe('entity-fields-required')
  })

  it('lays out flow layers, sequence messages, and entity grids', () => {
    const layers = computeFlowLayers(flowDiagram.nodes, flowDiagram.edges)
    expect(layers.get('client')).toBe(0)
    expect(layers.get('gateway')).toBeGreaterThan(layers.get('client') ?? 0)
    const flow = layoutDiagram(flowDiagram)
    expect(flow.nodes).toHaveLength(4)
    expect(flow.edges).toHaveLength(3)
    expect(flow.width).toBeGreaterThan(0)
    const sequence = layoutDiagram(
      sequenceVisual.kind === 'diagram' ? sequenceVisual.diagram : flowDiagram,
    )
    expect(sequence.nodes).toHaveLength(3)
    expect(sequence.edges).toHaveLength(4)
    const er = layoutDiagram(
      erVisual.kind === 'diagram' ? erVisual.diagram : flowDiagram,
    )
    expect(er.nodes).toHaveLength(2)
    expect(wrapDiagramLabel('AI inference gateway streaming', 12)).toHaveLength(
      3,
    )
  })
})

describe('animation helpers', () => {
  const animation =
    animationVisual.kind === 'animation' ? animationVisual.animation : null

  it('navigates steps, clamps bounds, and merges active overrides', () => {
    if (!animation) throw new Error('missing animation')
    let state = createAnimationState(animation, true)
    expect(state.playing).toBe(false)
    state = nextAnimationStep(state, 3, false)
    expect(state.index).toBe(1)
    state = nextAnimationStep(state, 3, false)
    state = nextAnimationStep(state, 3, false)
    expect(state.index).toBe(2)
    expect(state.playing).toBe(false)
    state = previousAnimationStep(state, 3)
    expect(state.index).toBe(1)
    state = resetAnimation(state)
    expect(state.index).toBe(0)
    const frame = resolveAnimationFrame(animation, 2)
    expect(frame.active.has('cell-2')).toBe(true)
    expect(frame.overrides['cell-2']?.fill).toBe('#10b981')
    expect(frame.overrides['cell-2']?.stroke).toBe('var(--notion-blue)')
  })

  it('rejects unknown animation targets and duplicate steps', () => {
    const base = {
      version: 1,
      id: 'bad',
      kind: 'animation',
      animation: {
        svg: {
          viewBox: [100, 100],
          elements: [
            { type: 'rect', id: 'a', props: { width: 10, height: 10 } },
          ],
        },
        steps: [{ id: 's1', active: ['missing'] }],
      },
    }
    expect(visualRejection(base)).toBe('unknown-animation-target')
    expect(
      visualRejection({
        ...base,
        animation: {
          ...base.animation,
          steps: [
            { id: 's1', active: ['a'] },
            { id: 's1', active: ['a'] },
          ],
        },
      }),
    ).toBe('duplicate-animation-step')
  })

  it('accepts camelCase SVG element ids in animation targets and overrides', () => {
    const spec = validVisual({
      version: 1,
      id: 'binary-search-labels',
      kind: 'animation',
      animation: {
        svg: {
          viewBox: [300, 120],
          elements: [
            { type: 'rect', id: 'cellA', props: { width: 40, height: 40 } },
            {
              type: 'text',
              id: 'lowT',
              props: { x: 10, y: 100, content: 'low' },
            },
            {
              type: 'text',
              id: 'midT',
              props: { x: 90, y: 100, content: 'mid' },
            },
          ],
        },
        steps: [
          {
            id: 's1',
            active: ['cellA'],
            overrides: { lowT: { opacity: 0.4 }, midT: { opacity: 1 } },
          },
        ],
      },
    })
    expect(spec.kind).toBe('animation')
  })
})

describe('native visualization envelope', () => {
  it('accepts wrapped and bare envelopes', () => {
    expect(readVisualizationToolSpec({ spec: diagramVisual }).ok).toBe(true)
    const bare = readVisualizationToolSpec(diagramVisual)
    expect(bare.ok).toBe(true)
    if (bare.ok) expect(bare.spec.id).toBe('architecture')
    const rejected = readVisualizationToolSpec({ kind: 'svg' })
    expect(rejected.ok).toBe(false)
    if (!rejected.ok) expect(rejected.reason).toBe('schema')
  })
})

describe('visualization rendering', () => {
  it('renders declarative SVG with namespaced defs and refs', () => {
    render(<VisualizationPart spec={svgVisual} storageKey="m1" />)
    expect(screen.getAllByText('Alur permintaan').length).toBeGreaterThan(0)
    const svg = document.querySelector('svg')
    expect(svg?.getAttribute('viewBox')).toBe('0 0 320 160')
    expect(document.getElementById('m1-request-flow-fade')).toBeTruthy()
    expect(document.getElementById('m1-request-flow-arrow')).toBeTruthy()
    const line = document.querySelector('line')
    expect(line?.getAttribute('marker-end')).toBe('url(#m1-request-flow-arrow)')
  })

  it('renders flow, sequence, and entity diagrams', () => {
    const { unmount } = render(
      <VisualizationPart spec={diagramVisual} storageKey="m1" />,
    )
    expect(screen.getByText('Arsitektur permintaan')).toBeTruthy()
    expect(screen.getByText('Cloudflare')).toBeTruthy()
    expect(screen.getByText('HTTPS')).toBeTruthy()
    unmount()
    render(<VisualizationPart spec={sequenceVisual} storageKey="m2" />)
    expect(screen.getByText('Siklus streaming')).toBeTruthy()
    expect(screen.getByText('token deltas')).toBeTruthy()
    cleanup()
    render(<VisualizationPart spec={erVisual} storageKey="m3" />)
    expect(screen.getByText('generation_runs')).toBeTruthy()
    expect(screen.getByText('user_id uuid')).toBeTruthy()
  })

  it('steps an animation with controls and applies active overrides', () => {
    render(<VisualizationPart spec={animationVisual} storageKey="m1" />)
    expect(screen.getByText(/Langkah\s*1\/3/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Berikutnya' }))
    expect(screen.getByText(/Langkah\s*2\/3/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Berikutnya' }))
    expect(screen.getByText(/Langkah\s*3\/3/)).toBeTruthy()
    const found = document.getElementById('m1-binary-search-cell-2')
    expect(found?.getAttribute('fill')).toBe('#10b981')
    fireEvent.click(screen.getByRole('button', { name: 'Sebelumnya' }))
    expect(screen.getByText(/Langkah\s*2\/3/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(screen.getByText(/Langkah\s*1\/3/)).toBeTruthy()
  })

  it('updates interactive SVG geometry from existing controls', () => {
    render(<GenerativeUiPart spec={interactiveTriangle} />)
    const lines = () => Array.from(document.querySelectorAll('line'))
    expect(lines().some((line) => line.getAttribute('x2') === '120')).toBe(true)
    expect(document.body.textContent).toContain('4.800')
    fireEvent.change(screen.getByLabelText('Alas'), {
      target: { value: '200' },
    })
    expect(lines().some((line) => line.getAttribute('x2') === '200')).toBe(true)
    expect(document.body.textContent).toContain('8.000')
  })

  it('recomputes a function plot when coefficients change', () => {
    render(<GenerativeUiPart spec={quadraticPlot} />)
    const firstPath = document
      .querySelector('svg:not(.lucide) path')
      ?.getAttribute('d')
    expect(firstPath).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Koefisien a'), {
      target: { value: '-1' },
    })
    const secondPath = document
      .querySelector('svg:not(.lucide) path')
      ?.getAttribute('d')
    expect(secondPath).toBeTruthy()
    expect(secondPath).not.toBe(firstPath)
  })

  it('rejects plot expressions with unknown refs', () => {
    const result = validateGenerativeUiSpec({
      version: 1,
      id: 'bad-plot',
      root: {
        type: 'Plot',
        id: 'plot',
        props: {
          expression: { type: 'ref', key: 'missing' },
          xMin: -1,
          xMax: 1,
        },
      },
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason).toBe('unknown-ref')
  })
})

describe('visualization response parts', () => {
  it('parses visual fences in order and hides incomplete payloads', () => {
    const content = `Sebelum.\n\n\`\`\`zona-visual\n${JSON.stringify(diagramVisual)}\n\`\`\`\n\nSesudah.`
    const parsed = parseResponseParts(content)
    expect(parsed.parts.map((part) => part.kind)).toEqual([
      'text',
      'visual',
      'text',
    ])
    const pending = parseResponseParts(
      'Penjelasan.\n\n```zona-visual\n{"version":1,"id":"partial"',
      { streaming: true },
    )
    expect(pending.pending).toBe(true)
    expect(JSON.stringify(pending.parts)).not.toContain('"version"')
  })

  it('keeps markdown and emits a restrained fallback for invalid visuals', () => {
    const parsed = parseResponseParts(
      'Sebelum.\n\n```zona-visual\n{"version":1,"id":"bad","kind":"svg"}\n```\n\nSesudah.',
    )
    expect(parsed.parts.map((part) => part.kind)).toEqual([
      'text',
      'visual-fallback',
      'text',
    ])
    expect(parsed.rejected).toBe(1)
    expect(
      normalizeResponseParts(parsed.parts)?.map((part) => part.kind),
    ).toEqual(['text', 'visual-fallback', 'text'])
  })

  it('normalizes persisted visual parts and strips them from copy', () => {
    const content = `Sebelum.\n\n\`\`\`zona-visual\n${JSON.stringify(diagramVisual)}\n\`\`\`\n\nSesudah.`
    const parts = normalizeResponseParts(parseResponseParts(content).parts)
    expect(parts?.map((part) => part.kind)).toEqual(['text', 'visual', 'text'])
    expect(
      normalizeResponseParts([
        { kind: 'visual', id: 'visual-future', spec: { version: 99 } },
      ]),
    ).toBeNull()
    expect(
      parseResponseParts(content)
        .parts.filter((part) => part.kind === 'text')
        .map((part) => (part.kind === 'text' ? part.text.trim() : ''))
        .join(' | '),
    ).toContain('Sebelum.')
  })

  it('assembles visual tool calls and falls back on invalid specs', () => {
    const assembled = buildResponsePartsFromAiContent([
      { type: 'text', text: 'Sebelum.' },
      {
        type: 'tool-call',
        toolName: 'render_zona_visual',
        input: { spec: diagramVisual },
      },
      { type: 'text', text: 'Sesudah.' },
    ])
    expect(assembled.parts.map((part) => part.kind)).toEqual([
      'text',
      'visual',
      'text',
    ])
    expect(assembled.hasVisual).toBe(true)
    const invalid = buildResponsePartsFromAiContent([
      {
        type: 'tool-call',
        toolName: 'render_zona_visual',
        input: { spec: { version: 1, id: 'bad', kind: 'svg' } },
      },
    ])
    expect(invalid.parts.map((part) => part.kind)).toEqual(['visual-fallback'])
  })

  it('emits ordered visual SSE events and rejects duplicates or invalid specs', async () => {
    async function* stream() {
      yield { type: 'text-delta', text: 'Sebelum.' }
      yield {
        type: 'tool-call',
        toolName: 'render_zona_visual',
        input: { spec: diagramVisual },
      }
      yield {
        type: 'tool-call',
        toolName: 'render_zona_visual',
        input: { spec: diagramVisual },
      }
      yield {
        type: 'tool-call',
        toolName: 'render_zona_visual',
        input: { spec: { version: 1, id: 'bad' } },
      }
      yield { type: 'text-delta', text: 'Sesudah.' }
      yield { type: 'finish', finishReason: 'stop' }
    }
    const response = createGenerativeUiSseStream(stream())
    const reader = response.getReader()
    const decoder = new TextDecoder()
    let output = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      output += decoder.decode(value, { stream: true })
    }
    const events = output
      .split('\n\n')
      .map((frame) => frame.trim())
      .filter((frame) => frame.startsWith('data:'))
      .map(
        (frame) => JSON.parse(frame.replace(/^data: /, '')) as { type: string },
      )
    expect(events.map((event) => event.type)).toEqual([
      'text-delta',
      'visual-spec',
      'visual-fallback',
      'visual-fallback',
      'text-delta',
      'generation-finish',
    ])
  })
})

describe('visualization ordering, isolation, and restoration', () => {
  it('renders Markdown, visualization, and G3 parts in response order', () => {
    const quiz = validSpec({
      version: 1,
      id: 'mixed-quiz',
      root: {
        type: 'Quiz',
        id: 'quiz',
        props: {
          questions: [
            {
              id: 'q1',
              prompt: 'Pertanyaan campuran?',
              type: 'single',
              options: [
                { id: 'a', label: 'A' },
                { id: 'b', label: 'B' },
              ],
              correct: ['a'],
            },
          ],
        },
      },
    })
    render(
      <AssistantContent
        content=""
        contentParts={[
          { kind: 'text', id: 'text-0', text: 'Sebelum.' },
          { kind: 'visual', id: 'visual-binary-search', spec: animationVisual },
          { kind: 'text', id: 'text-1', text: 'Di antara.' },
          { kind: 'ui', id: 'ui-mixed-quiz', spec: quiz },
          { kind: 'text', id: 'text-2', text: 'Sesudah.' },
        ]}
        isStreaming={false}
        storageKey="mixed"
        renderMarkdown={(text) => <p>{text}</p>}
      />,
    )
    const text = document.body.textContent ?? ''
    expect(text.indexOf('Sebelum.')).toBeLessThan(text.indexOf('Binary search'))
    expect(text.indexOf('Binary search')).toBeLessThan(
      text.indexOf('Di antara.'),
    )
    expect(text.indexOf('Di antara.')).toBeLessThan(
      text.indexOf('Pertanyaan campuran?'),
    )
    expect(text.indexOf('Pertanyaan campuran?')).toBeLessThan(
      text.indexOf('Sesudah.'),
    )
  })

  it('namespaces SVG ids independently across messages and compare columns', () => {
    render(
      <div>
        <VisualizationPart spec={svgVisual} storageKey="compare:a" />
        <VisualizationPart spec={svgVisual} storageKey="compare:b" />
      </div>,
    )
    const ids = Array.from(document.querySelectorAll('[id]')).map(
      (element) => element.id,
    )
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.some((id) => id.includes('compare-a-request-flow'))).toBe(true)
    expect(ids.some((id) => id.includes('compare-b-request-flow'))).toBe(true)
  })

  it('keeps animation state independent between two visualizations', () => {
    render(
      <div>
        <VisualizationPart spec={animationVisual} storageKey="one" />
        <VisualizationPart spec={animationVisual} storageKey="two" />
      </div>,
    )
    const labels = screen.getAllByText(/Langkah\s*1\/3/)
    expect(labels).toHaveLength(2)
    const nextButtons = screen.getAllByRole('button', { name: 'Berikutnya' })
    fireEvent.click(nextButtons[0] as HTMLElement)
    expect(screen.getByText(/Langkah\s*2\/3/)).toBeTruthy()
    expect(screen.getAllByText(/Langkah\s*1\/3/)).toHaveLength(1)
  })

  it('restores persisted visual parts through hydration', () => {
    const content = `Sebelum.\n\n\`\`\`zona-visual\n${JSON.stringify(diagramVisual)}\n\`\`\`\n\nSesudah.`
    const parts = normalizeResponseParts(parseResponseParts(content).parts)
    const hydrated = hydrateMessages([
      {
        id: 'message-g4',
        role: 'assistant',
        content,
        generationRuns: [
          {
            id: 'run-g4',
            modelId: 'model-1',
            routerModelId: 'router-1',
            status: 'completed',
            content,
            contentParts: parts,
          },
        ],
      },
    ])
    render(
      <AssistantContent
        content={hydrated[0]?.content ?? content}
        contentParts={hydrated[0]?.contentParts}
        isStreaming={false}
        storageKey="history:g4"
        renderMarkdown={(text) => <p>{text}</p>}
      />,
    )
    expect(screen.getByText('Arsitektur permintaan')).toBeTruthy()
    expect(screen.getByText('Sebelum.')).toBeTruthy()
    expect(screen.getByText('Sesudah.')).toBeTruthy()
  })
})

describe('acceptance scenarios (fixtures)', () => {
  it('A: architecture diagram is readable and directional', () => {
    render(<VisualizationPart spec={diagramVisual} storageKey="a" />)
    expect(screen.getByText('Browser')).toBeTruthy()
    expect(screen.getByText('App server')).toBeTruthy()
    expect(screen.getByText('AI gateway')).toBeTruthy()
    expect(document.querySelectorAll('marker')).toHaveLength(1)
  })

  it('B: interactive right triangle updates dimensions and area', () => {
    render(<GenerativeUiPart spec={interactiveTriangle} />)
    fireEvent.change(screen.getByLabelText('Tinggi'), {
      target: { value: '100' },
    })
    expect(document.body.textContent).toContain('6.000')
  })

  it('C: binary search animation has a meaningful array and controls', () => {
    render(<VisualizationPart spec={animationVisual} storageKey="c" />)
    expect(document.querySelectorAll('rect').length).toBeGreaterThanOrEqual(6)
    expect(screen.getByRole('button', { name: 'Putar' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reset' })).toBeTruthy()
  })

  it('D: quadratic plot responds to coefficient input', () => {
    render(<GenerativeUiPart spec={quadraticPlot} />)
    expect(screen.getByText('Fungsi kuadrat')).toBeTruthy()
    expect(document.querySelector('svg:not(.lucide) path')).toBeTruthy()
  })

  it('E: sequence diagram shows request and return direction', () => {
    render(<VisualizationPart spec={sequenceVisual} storageKey="e" />)
    expect(screen.getByText('POST /chat')).toBeTruthy()
    expect(screen.getByText('SSE')).toBeTruthy()
  })

  it('F: advanced preview can use a different visual style', () => {
    const preview = validSpec({
      version: 1,
      id: 'landing-preview',
      initialState: { tab: 'hero' },
      root: {
        type: 'Container',
        id: 'preview',
        props: {
          background: 'accent-coral',
          radius: 'lg',
          padding: 'md',
          elevation: 'subtle',
        },
        children: [
          {
            type: 'Text',
            id: 'brand',
            props: {
              text: 'Minimal SaaS',
              color: 'inverse',
              size: '2xl',
              font: 'serif',
              emphasis: 'semibold',
            },
          },
          {
            type: 'Tabs',
            id: 'tabs',
            props: { bind: 'tab' },
            children: [
              {
                type: 'Tab',
                id: 'hero',
                props: { label: 'Hero', value: 'hero' },
                children: [
                  {
                    type: 'Text',
                    id: 'hero-copy',
                    props: {
                      text: 'Satu produk, satu tujuan.',
                      color: 'inverse',
                      size: 'lg',
                    },
                  },
                ],
              },
              {
                type: 'Tab',
                id: 'pricing',
                props: { label: 'Pricing', value: 'pricing' },
                children: [
                  {
                    type: 'Metric',
                    id: 'price',
                    props: {
                      label: 'Mulai dari',
                      value: 'Rp99.000',
                      unit: '/bulan',
                      tone: 'inverse',
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    })
    render(<GenerativeUiPart spec={preview} />)
    expect(screen.getByText('Minimal SaaS')).toBeTruthy()
    expect(screen.getByText('Satu produk, satu tujuan.')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Pricing' }))
    expect(screen.getByText('Rp99.000')).toBeTruthy()
  })

  it('G: mixed Markdown, animation, and quiz keep order', () => {
    render(
      <AssistantContent
        content=""
        contentParts={[
          { kind: 'text', id: 'text-0', text: 'Penjelasan.' },
          { kind: 'visual', id: 'visual-binary-search', spec: animationVisual },
          { kind: 'text', id: 'text-1', text: 'Kuis.' },
        ]}
        isStreaming={false}
        storageKey="g"
        renderMarkdown={(text) => <p>{text}</p>}
      />,
    )
    const text = document.body.textContent ?? ''
    expect(text.indexOf('Penjelasan.')).toBeLessThan(
      text.indexOf('Binary search'),
    )
    expect(text.indexOf('Binary search')).toBeLessThan(text.indexOf('Kuis.'))
  })

  it('H: two compare-style visualizations do not share state', () => {
    render(
      <div>
        <VisualizationPart spec={animationVisual} storageKey="h:a" />
        <VisualizationPart spec={diagramVisual} storageKey="h:b" />
      </div>,
    )
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Berikutnya' })[0] as HTMLElement,
    )
    expect(screen.getByText(/Langkah\s*2\/3/)).toBeTruthy()
    expect(screen.getByText('Arsitektur permintaan')).toBeTruthy()
  })

  it('I: unsafe visuals fail safely and keep Markdown', () => {
    const unsafe = {
      version: 1,
      id: 'unsafe',
      kind: 'svg',
      svg: {
        viewBox: [100, 100],
        elements: [
          {
            type: 'rect',
            props: { width: 10, height: 10, fill: 'url(https://x)' },
          },
        ],
      },
    }
    expect(validateVisualizationSpec(unsafe).ok).toBe(false)
    render(
      <AssistantContent
        content={`Sebelum.\n\n\`\`\`zona-visual\n${JSON.stringify(unsafe)}\n\`\`\`\n\nSesudah.`}
        isStreaming={false}
        storageKey="i"
        renderMarkdown={(text) => <p>{text}</p>}
      />,
    )
    expect(screen.getByText('Sebelum.')).toBeTruthy()
    expect(screen.getByText('Sesudah.')).toBeTruthy()
    expect(screen.getByRole('note').textContent).toBe(
      'Visualisasi tidak dapat ditampilkan.',
    )
  })

  it('J: history restoration re-renders persisted visualizations', () => {
    const content = `\`\`\`zona-visual\n${JSON.stringify(animationVisual)}\n\`\`\``
    const parts = normalizeResponseParts(parseResponseParts(content).parts)
    const hydrated = hydrateMessages([
      {
        id: 'message-j',
        role: 'assistant',
        content,
        generationRuns: [
          {
            id: 'run-j',
            modelId: 'model-1',
            routerModelId: 'router-1',
            status: 'completed',
            content,
            contentParts: parts,
          },
        ],
      },
    ])
    render(
      <AssistantContent
        content={hydrated[0]?.content ?? content}
        contentParts={hydrated[0]?.contentParts}
        isStreaming={false}
        storageKey="history:j"
        renderMarkdown={(text) => <p>{text}</p>}
      />,
    )
    expect(screen.getByText('Binary search')).toBeTruthy()
  })

  it('K: ordinary chat stays Markdown and loads no visualization', () => {
    const parsed = parseResponseParts('Jelaskan HTTP/2 secara singkat.')
    expect(parsed.parts.map((part) => part.kind)).toEqual(['text'])
    expect(buildVisualizationGuide('plain-markdown')).toBeNull()
    const assembled = buildResponsePartsFromAiContent([
      { type: 'text', text: 'HTTP/2 memakai multiplexing.' },
    ])
    expect(assembled.hasVisual).toBe(false)
    render(
      <AssistantContent
        content="HTTP/2 memakai multiplexing."
        isStreaming={false}
        storageKey="k"
        renderMarkdown={(text) => <p>{text}</p>}
      />,
    )
    expect(document.querySelector('svg')).toBeNull()
  })
})

describe('G4 compatibility hardening', () => {
  it('supports sqrt and numeric literal strings without eval', () => {
    const expression = calcExpressionSchema.parse({
      type: 'sqrt',
      value: { type: 'literal', value: '9' },
    })
    expect(evaluateCalcExpression(expression, () => undefined)).toEqual({
      ok: true,
      value: 3,
    })
    const negative = calcExpressionSchema.parse({
      type: 'sqrt',
      value: { type: 'literal', value: -4 },
    })
    expect(evaluateCalcExpression(negative, () => undefined)).toEqual({
      ok: false,
      error: 'invalid-operation',
    })
  })

  it('accepts four-number SVG view boxes with positive dimensions', () => {
    const spec = validVisual({
      version: 1,
      id: 'offset-viewbox',
      kind: 'svg',
      svg: {
        viewBox: [10, 20, 100, 80],
        elements: [{ type: 'rect', props: { width: 10, height: 10 } }],
      },
    })
    render(<VisualizationPart spec={spec} storageKey="offset" />)
    expect(document.querySelector('svg')?.getAttribute('viewBox')).toBe(
      '10 20 100 80',
    )
  })

  it('rejects forbidden keys at the visualization envelope boundary', () => {
    expect(
      visualRejection({
        version: 1,
        id: 'unsafe',
        kind: 'svg',
        svg: {
          viewBox: [100, 100],
          elements: [
            {
              type: 'rect',
              props: { width: 10, height: 10, style: 'fill:red' },
            },
          ],
        },
      }),
    ).toBe('forbidden-key')
  })

  it('allows a static mockup button without an action', () => {
    const spec = validSpec({
      version: 1,
      id: 'mockup-button',
      root: {
        type: 'Button',
        id: 'mock',
        props: { label: 'Mulai', variant: 'primary' },
      },
    })
    render(<GenerativeUiPart spec={spec} />)
    const button = screen.getByRole('button', { name: 'Mulai' })
    expect(button.hasAttribute('disabled')).toBe(true)
  })

  it('accepts dashed diagram edges via lineStyle', () => {
    const spec = validVisual({
      version: 1,
      id: 'dashed-flow',
      kind: 'diagram',
      diagram: {
        type: 'flow',
        nodes: [
          { id: 'a', label: 'A' },
          { id: 'b', label: 'B' },
        ],
        edges: [{ from: 'a', to: 'b', lineStyle: 'dashed' }],
      },
    })
    expect(spec.kind).toBe('diagram')
  })
})
