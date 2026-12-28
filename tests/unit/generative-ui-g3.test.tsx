import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AssistantContent } from '../../src/components/chat/AssistantContent'
import { GenerativeUiPart } from '../../src/components/chat/generative-ui/GenerativeUiPart'
import { GENERATIVE_UI_REGISTRY } from '../../src/components/chat/generative-ui/registry'
import {
  analyzeCalcExpression,
  type CalcExpression,
  calcExpressionSchema,
  evaluateCalcDerived,
  evaluateCalcExpression,
  formatCalcNumber,
} from '../../src/lib/generative-ui/calc'
import { GENERATIVE_UI_CATALOG } from '../../src/lib/generative-ui/catalog'
import {
  buildChartSegments,
  buildPieArcs,
  computeChartScale,
  formatChartValue,
} from '../../src/lib/generative-ui/chart'
import {
  buildChecklistCopyText,
  countCompletedChecklistItems,
  toggleChecklistItem,
} from '../../src/lib/generative-ui/checklist'
import {
  normalizeResponseParts,
  parseResponseParts,
} from '../../src/lib/generative-ui/parts'
import {
  canCheckQuizQuestion,
  checkQuizQuestion,
  createQuizSession,
  finishQuiz,
  isQuizComplete,
  restartQuiz,
  scoreQuiz,
  selectQuizAnswer,
} from '../../src/lib/generative-ui/quiz'
import {
  type GenerativeUiSpec,
  validateGenerativeUiSpec,
} from '../../src/lib/generative-ui/schema'
import {
  createGenerativeUiState,
  evaluateGenerativeUiDerived,
  matchesGenerativeUiCondition,
  resolveGenerativeUiText,
} from '../../src/lib/generative-ui/state'
import {
  filterTableRows,
  formatTableCell,
  sortTableRows,
  summarizeTableColumn,
  tableToTsv,
} from '../../src/lib/generative-ui/table'
import { readGenerativeUiToolSpec } from '../../src/lib/generative-ui/tool'
import { hydrateMessages } from '../../src/lib/utils/conversation-hydration'

afterEach(cleanup)

function validSpec(raw: unknown): GenerativeUiSpec {
  const result = validateGenerativeUiSpec(raw)
  if (!result.ok) throw new Error(`Expected valid spec: ${result.reason}`)
  return result.spec
}

function rejection(raw: unknown): string {
  const result = validateGenerativeUiSpec(raw)
  if (result.ok) throw new Error('Expected spec to be rejected')
  return result.reason
}

const ref = (key: string): CalcExpression => ({ type: 'ref', key })
const lit = (value: number): CalcExpression => ({ type: 'literal', value })

const discountSpec = validSpec({
  version: 1,
  id: 'discount-calculator',
  initialState: { price: 200000, discount: 10 },
  derived: {
    saving: {
      type: 'percent',
      value: ref('discount'),
      of: ref('price'),
    },
    final: {
      type: 'binary',
      op: 'sub',
      left: ref('price'),
      right: ref('saving'),
    },
    finalText: {
      type: 'format',
      value: ref('final'),
      formatStyle: 'currency',
      currency: 'IDR',
    },
  },
  root: {
    type: 'Stack',
    id: 'root',
    props: { gap: 'md' },
    children: [
      { type: 'Heading', id: 'title', props: { text: 'Kalkulator diskon' } },
      {
        type: 'NumericInput',
        id: 'price-input',
        props: {
          label: 'Harga',
          bind: 'price',
          min: 0,
          max: 10000000,
          required: true,
        },
      },
      {
        type: 'Slider',
        id: 'discount-slider',
        props: { label: 'Diskon', bind: 'discount', min: 0, max: 50 },
      },
      {
        type: 'Metric',
        id: 'final-metric',
        props: { label: 'Harga akhir', value: { derived: 'finalText' } },
      },
      {
        type: 'Progress',
        id: 'discount-progress',
        props: {
          label: 'Diskon',
          value: { state: 'discount' },
          max: 50,
          unit: '%',
        },
      },
    ],
  },
})

const chartSpec = validSpec({
  version: 1,
  id: 'credit-chart',
  root: {
    type: 'Chart',
    id: 'chart',
    props: {
      kind: 'bar',
      title: 'Alokasi kredit paket',
      categories: ['Free', 'Pro', 'Max'],
      series: [{ name: 'Kredit', values: [100, 500, null] }],
      unit: 'kredit',
      caption: 'Data ilustratif.',
    },
  },
})

const checklistSpec = validSpec({
  version: 1,
  id: 'deploy-checklist',
  root: {
    type: 'Checklist',
    id: 'checklist',
    props: {
      title: 'Checklist deploy',
      items: [
        { id: 'build', label: 'Build aplikasi' },
        {
          id: 'test',
          label: 'Jalankan tes',
          description: 'Unit dan integrasi',
        },
        { id: 'ship', label: 'Rilis produksi' },
      ],
    },
  },
})

const tableSpec = validSpec({
  version: 1,
  id: 'model-table',
  root: {
    type: 'Table',
    id: 'table',
    props: {
      title: 'Perbandingan paket',
      filterable: true,
      selectable: true,
      columns: [
        { label: 'Model', sortable: true },
        { label: 'Kredit', format: 'number', sortable: true, summary: 'sum' },
        { label: 'Harga', format: 'currency' },
      ],
      rows: [
        ['Beta', 300, 50000],
        ['Alpha', 100, 15000],
        ['Gamma', null, 20000],
      ],
    },
  },
})

const quizSpec = validSpec({
  version: 1,
  id: 'react-quiz',
  root: {
    type: 'Quiz',
    id: 'quiz',
    props: {
      title: 'Dasar React',
      questions: [
        {
          id: 'q1',
          prompt: 'Apa itu JSX?',
          type: 'single',
          options: [
            { id: 'a', label: 'Sintaks mirip HTML' },
            { id: 'b', label: 'Library routing' },
          ],
          correct: ['a'],
          explanation: 'JSX memungkinkan penulisan elemen.',
        },
        {
          id: 'q2',
          prompt: 'Pilih hook bawaan React.',
          type: 'multi',
          options: [
            { id: 'a', label: 'useState' },
            { id: 'b', label: 'useFetch' },
            { id: 'c', label: 'useEffect' },
          ],
          correct: ['a', 'c'],
        },
      ],
    },
  },
})

describe('calc engine', () => {
  it('evaluates arithmetic, percent, rounding, and formatting without eval', () => {
    expect(
      evaluateCalcExpression(
        {
          type: 'binary',
          op: 'mul',
          left: {
            type: 'percent',
            value: lit(15),
            of: lit(200),
          },
          right: lit(2),
        },
        () => undefined,
      ),
    ).toEqual({ ok: true, value: 60 })
    expect(
      evaluateCalcExpression(
        { type: 'round', value: lit(1.005), digits: 2 },
        () => undefined,
      ),
    ).toEqual({ ok: true, value: 1.01 })
    expect(
      evaluateCalcExpression(
        {
          type: 'abs',
          value: { type: 'binary', op: 'sub', left: lit(3), right: lit(9) },
        },
        () => undefined,
      ),
    ).toEqual({ ok: true, value: 6 })
    expect(
      formatCalcNumber(170000, { style: 'currency', currency: 'IDR' }),
    ).toContain('170.000')
  })

  it('evaluates comparisons, booleans, conditionals, and aggregates', () => {
    const resolve = (key: string) => (key === 'score' ? 72 : undefined)
    const condition: CalcExpression = {
      type: 'conditional',
      condition: {
        type: 'compare',
        op: 'gte',
        left: ref('score'),
        right: lit(70),
      },
      consequent: lit(1),
      alternate: lit(0),
    }
    expect(evaluateCalcExpression(condition, resolve)).toEqual({
      ok: true,
      value: 1,
    })
    expect(
      evaluateCalcExpression(
        {
          type: 'logical',
          op: 'and',
          values: [
            { type: 'compare', op: 'gt', left: ref('score'), right: lit(50) },
            {
              type: 'not',
              value: {
                type: 'compare',
                op: 'eq',
                left: ref('score'),
                right: lit(100),
              },
            },
          ],
        },
        resolve,
      ),
    ).toEqual({ ok: true, value: true })
    expect(
      evaluateCalcExpression(
        {
          type: 'aggregate',
          op: 'avg',
          values: [lit(2), lit(4), lit(6)],
        },
        resolve,
      ),
    ).toEqual({ ok: true, value: 4 })
  })

  it('accepts boolean literals in toggle comparisons', () => {
    const expression: CalcExpression = {
      type: 'conditional',
      condition: {
        type: 'compare',
        op: 'eq',
        left: ref('enabled'),
        right: { type: 'literal', value: true },
      },
      consequent: lit(110),
      alternate: lit(100),
    }
    expect(calcExpressionSchema.safeParse(expression).success).toBe(true)
    expect(
      evaluateCalcExpression(expression, (key) =>
        key === 'enabled' ? true : undefined,
      ),
    ).toEqual({ ok: true, value: 110 })
  })

  it('fails closed on division by zero, missing refs, and non-finite values', () => {
    expect(
      evaluateCalcExpression(
        { type: 'binary', op: 'div', left: lit(1), right: lit(0) },
        () => undefined,
      ),
    ).toEqual({ ok: false, error: 'division-by-zero' })
    expect(evaluateCalcExpression(ref('missing'), () => undefined)).toEqual({
      ok: false,
      error: 'missing-ref',
    })
    expect(
      evaluateCalcExpression(
        { type: 'binary', op: 'pow', left: lit(10), right: lit(400) },
        () => undefined,
      ),
    ).toEqual({ ok: false, error: 'invalid-operation' })
    expect(evaluateCalcExpression(ref('name'), () => 'abc')).toEqual({
      ok: true,
      value: 'abc',
    })
    expect(
      evaluateCalcExpression(
        { type: 'binary', op: 'add', left: ref('name'), right: lit(1) },
        () => 'abc',
      ),
    ).toEqual({ ok: false, error: 'invalid-number' })
  })

  it('evaluates dependent derived values and propagates errors safely', () => {
    const result = evaluateCalcDerived(
      {
        saving: { type: 'percent', value: ref('discount'), of: ref('price') },
        final: {
          type: 'binary',
          op: 'sub',
          left: ref('price'),
          right: ref('saving'),
        },
        broken: { type: 'binary', op: 'div', left: lit(1), right: lit(0) },
      },
      { price: 200, discount: 10 },
    )
    expect(result.values.final).toBe(180)
    expect(result.errors.broken).toBe('division-by-zero')
    expect(result.values.broken).toBeUndefined()
  })

  it('reports expression depth and node complexity', () => {
    let deep: CalcExpression = lit(1)
    for (let index = 0; index < 12; index++) {
      deep = { type: 'abs', value: deep }
    }
    const analysis = analyzeCalcExpression(deep)
    expect(analysis.depth).toBeGreaterThan(12)
    expect(analysis.nodes).toBe(13)
  })
})

describe('G3 schema validation', () => {
  it('keeps catalog and registry in lockstep', () => {
    expect(Object.keys(GENERATIVE_UI_REGISTRY).sort()).toEqual(
      Object.keys(GENERATIVE_UI_CATALOG).sort(),
    )
  })

  it('accepts the composed calculator, chart, checklist, table, and quiz specs', () => {
    expect(discountSpec.derived?.finalText).toBeDefined()
    expect(chartSpec.root.type).toBe('Chart')
    expect(checklistSpec.root.type).toBe('Checklist')
    expect(tableSpec.root.type).toBe('Table')
    expect(quizSpec.root.type).toBe('Quiz')
  })

  it('rejects derived state conflicts, unknown refs, and circular dependencies', () => {
    expect(
      rejection({
        version: 1,
        id: 'bad',
        initialState: { total: 1 },
        derived: { total: lit(2) },
        root: { type: 'Text', id: 'root', props: { text: 'x' } },
      }),
    ).toBe('derived-state-conflict')
    expect(
      rejection({
        version: 1,
        id: 'bad',
        derived: { total: ref('missing') },
        root: { type: 'Text', id: 'root', props: { text: 'x' } },
      }),
    ).toBe('unknown-ref')
    expect(
      rejection({
        version: 1,
        id: 'bad',
        derived: { a: ref('b'), b: ref('a') },
        root: { type: 'Text', id: 'root', props: { text: 'x' } },
      }),
    ).toBe('circular-reference')
  })

  it('rejects over-complex expressions and unknown derived bindings', () => {
    let counter = 0
    const tree = (level: number): CalcExpression => {
      if (level === 0) return lit(counter++)
      return {
        type: 'aggregate',
        op: 'sum',
        values: [tree(level - 1), tree(level - 1)],
      }
    }
    const wide = tree(7)
    expect(
      rejection({
        version: 1,
        id: 'bad',
        derived: { total: wide },
        root: { type: 'Text', id: 'root', props: { text: 'x' } },
      }),
    ).toBe('expression-too-complex')
    expect(
      rejection({
        version: 1,
        id: 'bad',
        root: {
          type: 'Text',
          id: 'root',
          props: { text: { derived: 'nope' } },
        },
      }),
    ).toBe('unknown-derived-key')
  })

  it('rejects control bindings with the wrong state type', () => {
    const cases = [
      {
        node: {
          type: 'NumericInput',
          id: 'root',
          props: { bind: 'name' },
        },
        state: { name: 'Zona' },
      },
      {
        node: {
          type: 'Toggle',
          id: 'root',
          props: { label: 'On', bind: 'name' },
        },
        state: { name: 'Zona' },
      },
      {
        node: {
          type: 'Slider',
          id: 'root',
          props: { bind: 'name', min: 0, max: 10 },
        },
        state: { name: 'Zona' },
      },
    ]
    for (const entry of cases) {
      expect(
        rejection({
          version: 1,
          id: 'bad',
          initialState: entry.state,
          root: entry.node,
        }),
      ).toBe('state-type-mismatch')
    }
  })

  it('rejects invalid slider ranges, option duplicates, and segmented mismatches', () => {
    expect(
      rejection({
        version: 1,
        id: 'bad',
        initialState: { amount: 5 },
        root: {
          type: 'Slider',
          id: 'root',
          props: { bind: 'amount', min: 10, max: 10 },
        },
      }),
    ).toBe('invalid-range')
    expect(
      rejection({
        version: 1,
        id: 'bad',
        initialState: { mode: 'a' },
        root: {
          type: 'SegmentedControl',
          id: 'root',
          props: {
            bind: 'mode',
            options: [
              { value: 'a', label: 'A' },
              { value: 'a', label: 'B' },
            ],
          },
        },
      }),
    ).toBe('duplicate-option-value')
    expect(
      rejection({
        version: 1,
        id: 'bad',
        initialState: { mode: 'c' },
        root: {
          type: 'SegmentedControl',
          id: 'root',
          props: {
            bind: 'mode',
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
            ],
          },
        },
      }),
    ).toBe('state-option-mismatch')
  })

  it('validates tabs structure and active value', () => {
    const tab = (value: string) => ({
      type: 'Tab',
      id: `tab-${value}`,
      props: { label: value, value },
      children: [{ type: 'Text', id: `text-${value}`, props: { text: value } }],
    })
    expect(
      validSpec({
        version: 1,
        id: 'tabs',
        initialState: { active: 'one' },
        root: {
          type: 'Tabs',
          id: 'tabs-root',
          props: { bind: 'active' },
          children: [tab('one'), tab('two')],
        },
      }).root.type,
    ).toBe('Tabs')
    expect(
      rejection({
        version: 1,
        id: 'bad',
        initialState: { active: 'one' },
        root: {
          type: 'Tabs',
          id: 'tabs-root',
          props: { bind: 'active' },
          children: [{ type: 'Text', id: 'x', props: { text: 'x' } }],
        },
      }),
    ).toBe('invalid-child')
    expect(
      rejection({
        version: 1,
        id: 'bad',
        initialState: { active: 'one' },
        root: {
          type: 'Stack',
          id: 'root',
          children: [tab('one')],
        },
      }),
    ).toBe('invalid-child')
  })

  it('validates quiz ids, correct references, and correct counts', () => {
    const quiz = (questions: unknown[]) => ({
      version: 1,
      id: 'bad',
      root: {
        type: 'Quiz',
        id: 'quiz',
        props: { questions },
      },
    })
    const base = {
      id: 'q1',
      prompt: 'Q',
      type: 'single',
      options: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
      correct: ['a'],
    }
    expect(rejection(quiz([{ ...base, correct: ['missing'] }]))).toBe(
      'unknown-correct-answer',
    )
    expect(rejection(quiz([{ ...base, correct: ['a', 'b'] }]))).toBe(
      'invalid-correct-count',
    )
    expect(rejection(quiz([base, { ...base }]))).toBe('duplicate-question-id')
    expect(
      rejection(
        quiz([
          {
            ...base,
            type: 'truefalse',
            options: [
              { id: 'a', label: 'A' },
              { id: 'b', label: 'B' },
              { id: 'c', label: 'C' },
            ],
          },
        ]),
      ),
    ).toBe('invalid-truefalse')
    expect(
      rejection(
        quiz([
          {
            ...base,
            type: 'multi',
            correct: ['a', 'b'],
          },
        ]),
      ),
    ).toBe('invalid-correct-count')
    const tooMany = Array.from({ length: 21 }, (_, index) => ({
      ...base,
      id: `q-${index}`,
    }))
    expect(rejection(quiz(tooMany))).toBe('schema')
  })

  it('validates chart datasets, null handling, and table dimensions', () => {
    const chart = (props: Record<string, unknown>) => ({
      version: 1,
      id: 'bad',
      root: { type: 'Chart', id: 'chart', props },
    })
    expect(
      rejection(
        chart({
          kind: 'bar',
          categories: ['A', 'B'],
          series: [{ name: 'S', values: [1] }],
        }),
      ),
    ).toBe('chart-length-mismatch')
    expect(
      rejection(
        chart({
          kind: 'line',
          categories: ['A', 'B'],
          series: [{ name: 'S', values: [null, null] }],
        }),
      ),
    ).toBe('empty-chart-data')
    expect(
      rejection(
        chart({
          kind: 'pie',
          slices: [
            { label: 'A', value: 1 },
            { label: 'A', value: 2 },
          ],
        }),
      ),
    ).toBe('duplicate-slice-label')
    expect(
      rejection(
        chart({
          kind: 'pie',
          slices: [{ label: 'A', value: 0 }],
        }),
      ),
    ).toBe('empty-chart-data')
    expect(
      rejection({
        version: 1,
        id: 'bad',
        root: {
          type: 'Table',
          id: 'table',
          props: {
            columns: [{ label: 'A' }, { label: 'A' }],
            rows: [[1, 2]],
          },
        },
      }),
    ).toBe('duplicate-column-label')
    expect(
      rejection({
        version: 1,
        id: 'bad',
        root: {
          type: 'Table',
          id: 'table',
          props: {
            columns: [{ label: 'A' }, { label: 'B' }],
            rows: [[1]],
          },
        },
      }),
    ).toBe('table-row-length-mismatch')
  })

  it('rejects duplicate checklist item ids and forbidden keys on new nodes', () => {
    expect(
      rejection({
        version: 1,
        id: 'bad',
        root: {
          type: 'Checklist',
          id: 'checklist',
          props: {
            items: [
              { id: 'a', label: 'A' },
              { id: 'a', label: 'B' },
            ],
          },
        },
      }),
    ).toBe('duplicate-item-id')
    expect(
      rejection({
        version: 1,
        id: 'bad',
        root: {
          type: 'Metric',
          id: 'metric',
          props: { label: 'A', value: '1', style: 'color: red' },
        },
      }),
    ).toBe('forbidden-key')
  })
})

describe('native tool envelope', () => {
  it('accepts both the wrapped and bare spec envelope', () => {
    const wrapped = readGenerativeUiToolSpec({ spec: checklistSpec })
    expect(wrapped.ok).toBe(true)
    const bare = readGenerativeUiToolSpec(checklistSpec)
    expect(bare.ok).toBe(true)
    if (bare.ok) expect(bare.spec.id).toBe('deploy-checklist')
    const rejected = readGenerativeUiToolSpec({ type: 'Checklist' })
    expect(rejected.ok).toBe(false)
    if (!rejected.ok) expect(rejected.reason).toBe('schema')
  })
})

describe('derived state integration', () => {
  it('resolves derived text, numeric props, and disabled conditions', () => {
    const state = createGenerativeUiState(discountSpec)
    const derived = evaluateGenerativeUiDerived(discountSpec, state)
    expect(derived.values.final).toBe(180000)
    expect(
      resolveGenerativeUiText({ derived: 'finalText' }, state, derived),
    ).toContain('180.000')
    expect(resolveGenerativeUiText({ state: 'price' }, state, derived)).toBe(
      '200000',
    )
    expect(
      matchesGenerativeUiCondition({ state: 'price', equals: 200000 }, state),
    ).toBe(true)
    expect(matchesGenerativeUiCondition(undefined, state)).toBe(false)
  })

  it('renders a dash instead of crashing when a derived value fails', () => {
    const spec = validSpec({
      version: 1,
      id: 'broken-derived',
      initialState: { price: 100 },
      derived: {
        broken: {
          type: 'binary',
          op: 'div',
          left: ref('price'),
          right: lit(0),
        },
      },
      root: {
        type: 'Text',
        id: 'text',
        props: { text: { derived: 'broken' } },
      },
    })
    render(<GenerativeUiPart spec={spec} />)
    expect(screen.getByText('—')).toBeTruthy()
  })
})

describe('checklist helpers and rendering', () => {
  it('tracks completion independently and builds copy text', () => {
    const items =
      checklistSpec.root.type === 'Checklist'
        ? checklistSpec.root.props.items
        : []
    let completion = toggleChecklistItem({}, 'build')
    completion = toggleChecklistItem(completion, 'test')
    expect(countCompletedChecklistItems(items, completion)).toBe(2)
    expect(buildChecklistCopyText('Checklist', items, completion)).toBe(
      'Checklist\n- [x] Build aplikasi\n- [x] Jalankan tes\n- [ ] Rilis produksi',
    )
    completion = toggleChecklistItem(completion, 'build')
    expect(countCompletedChecklistItems(items, completion)).toBe(1)
  })

  it('updates progress, resets, and keeps two checklists independent', () => {
    const second = validSpec({
      version: 1,
      id: 'second-checklist',
      root: {
        type: 'Checklist',
        id: 'second',
        props: {
          title: 'Checklist kedua',
          items: [
            { id: 'one', label: 'Satu' },
            { id: 'two', label: 'Dua' },
          ],
        },
      },
    })
    render(
      <div>
        <GenerativeUiPart spec={checklistSpec} />
        <GenerativeUiPart spec={second} />
      </div>,
    )
    expect(screen.getByText('0/3 selesai')).toBeTruthy()
    expect(screen.getByText('0/2 selesai')).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: /Build aplikasi/ }))
    fireEvent.click(screen.getByRole('checkbox', { name: /Jalankan tes/ }))
    expect(screen.getByText('2/3 selesai')).toBeTruthy()
    expect(screen.getByText('0/2 selesai')).toBeTruthy()
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Reset' })[0] as HTMLElement,
    )
    expect(screen.getByText('0/3 selesai')).toBeTruthy()
  })
})

describe('quiz logic and rendering', () => {
  const quizProps = quizSpec.root.type === 'Quiz' ? quizSpec.root.props : null
  const questions = quizProps?.questions ?? []

  it('scores set equality, ignores order, and requires every question', () => {
    expect(questions).toHaveLength(2)
    const q1 = questions[0]
    const q2 = questions[1]
    if (!q1 || !q2) throw new Error('missing questions')
    expect(
      scoreQuiz(quizProps ?? { questions: [] }, { q1: ['a'], q2: ['c', 'a'] }),
    ).toMatchObject({
      correct: 2,
      total: 2,
      percent: 100,
    })
    expect(
      scoreQuiz(quizProps ?? { questions: [] }, { q1: ['b'], q2: ['a'] }),
    ).toMatchObject({
      correct: 0,
      percent: 0,
    })
    let session = createQuizSession()
    session = selectQuizAnswer(session, q1, 'a')
    expect(canCheckQuizQuestion(session, q1)).toBe(true)
    session = checkQuizQuestion(session, q1)
    expect(canCheckQuizQuestion(session, q1)).toBe(false)
    expect(selectQuizAnswer(session, q1, 'b')).toBe(session)
    expect(isQuizComplete(session, quizProps ?? { questions: [] })).toBe(false)
    expect(finishQuiz(session, quizProps ?? { questions: [] }).finished).toBe(
      false,
    )
    session = selectQuizAnswer(session, q2, 'a')
    session = selectQuizAnswer(session, q2, 'c')
    session = checkQuizQuestion(session, q2)
    expect(isQuizComplete(session, quizProps ?? { questions: [] })).toBe(true)
    session = finishQuiz(session, quizProps ?? { questions: [] })
    expect(session.finished).toBe(true)
    expect(restartQuiz().finished).toBe(false)
  })

  it('hides answers until selection and supports navigation, score, and restart', () => {
    render(<GenerativeUiPart spec={quizSpec} />)
    expect(screen.getByText('Apa itu JSX?')).toBeTruthy()
    expect(screen.queryByText('Jawaban benar.')).toBeNull()
    expect(screen.queryByText('JSX memungkinkan penulisan elemen.')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'Sintaks mirip HTML' }))
    expect(screen.getByText('Jawaban benar.')).toBeTruthy()
    expect(screen.getByText('JSX memungkinkan penulisan elemen.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Berikutnya' }))
    expect(screen.getByText('Pilih hook bawaan React.')).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: 'useState' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'useEffect' }))
    fireEvent.click(screen.getByRole('button', { name: 'Periksa jawaban' }))
    expect(screen.getByText('Jawaban benar.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Lihat skor' }))
    expect(screen.getByText('2 dari 2 benar (100%)')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Ulangi kuis' }))
    expect(screen.getByText('Apa itu JSX?')).toBeTruthy()
  })

  it('waits for explicit checking when reveal is onSubmit', () => {
    const spec = validSpec({
      version: 1,
      id: 'submit-quiz',
      root: {
        type: 'Quiz',
        id: 'quiz',
        props: {
          reveal: 'onSubmit',
          questions: [
            {
              id: 'q1',
              prompt: 'Ibu kota Indonesia?',
              type: 'single',
              options: [
                { id: 'a', label: 'Jakarta' },
                { id: 'b', label: 'Bandung' },
              ],
              correct: ['a'],
              explanation: 'Jakarta adalah ibu kota.',
            },
          ],
        },
      },
    })
    render(<GenerativeUiPart spec={spec} />)
    fireEvent.click(screen.getByRole('radio', { name: 'Jakarta' }))
    expect(screen.queryByText('Jawaban benar.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Periksa jawaban' }))
    expect(screen.getByText('Jawaban benar.')).toBeTruthy()
    expect(screen.getByText('Jakarta adalah ibu kota.')).toBeTruthy()
  })
})

describe('table helpers and rendering', () => {
  const columns =
    tableSpec.root.type === 'Table' ? tableSpec.root.props.columns : []
  const rows = tableSpec.root.type === 'Table' ? tableSpec.root.props.rows : []

  it('sorts, filters, summarizes, and copies actual rows', () => {
    expect(columns).toHaveLength(3)
    const ascending = sortTableRows(rows, { column: 1, direction: 'asc' })
    expect(ascending.map((row) => row[0])).toEqual(['Alpha', 'Beta', 'Gamma'])
    const descending = sortTableRows(rows, { column: 1, direction: 'desc' })
    expect(descending.map((row) => row[0])).toEqual(['Beta', 'Alpha', 'Gamma'])
    const filtered = filterTableRows(rows, columns, 'alp')
    expect(filtered.map((row) => row[0])).toEqual(['Alpha'])
    expect(summarizeTableColumn(rows, 1, 'sum')).toBe(400)
    expect(summarizeTableColumn(rows, 1, 'count')).toBe(2)
    expect(tableToTsv(columns, filtered)).toContain('Alpha\t100\t')
    expect(formatTableCell(50000, 'currency')).toContain('50.000')
    expect(formatTableCell(0.5, 'currency', 'USD')).toContain('$')
    expect(formatTableCell(null, 'number')).toBe('—')
  })

  it('sorts, filters, and summarizes the rendered rows', () => {
    render(<GenerativeUiPart spec={tableSpec} />)
    const initialText = document.body.textContent ?? ''
    expect(initialText.indexOf('Beta')).toBeLessThan(
      initialText.indexOf('Alpha'),
    )
    expect(screen.getByText('400')).toBeTruthy()
    const sortButton = screen.getByRole('button', { name: /Kredit/ })
    fireEvent.click(sortButton)
    const ascendingText = document.body.textContent ?? ''
    expect(ascendingText.indexOf('Alpha')).toBeLessThan(
      ascendingText.indexOf('Beta'),
    )
    fireEvent.click(sortButton)
    const descendingText = document.body.textContent ?? ''
    expect(descendingText.indexOf('Beta')).toBeLessThan(
      descendingText.indexOf('Alpha'),
    )
    fireEvent.change(screen.getByLabelText('Filter Perbandingan paket'), {
      target: { value: 'alp' },
    })
    expect(screen.queryByText('Beta')).toBeNull()
    expect(screen.getAllByText('100').length).toBeGreaterThan(0)
  })
})

describe('chart helpers and rendering', () => {
  it('builds scales, gaps, and pie arcs without inventing zeros', () => {
    const scale = computeChartScale([100, 500, null], true)
    expect(scale.min).toBe(0)
    expect(scale.max).toBeGreaterThanOrEqual(500)
    const segments = buildChartSegments([1, null, 3, 4])
    expect(segments).toHaveLength(2)
    expect(segments[0]).toEqual([{ index: 0, value: 1 }])
    expect(segments[1]?.map((point) => point.index)).toEqual([2, 3])
    const arcs = buildPieArcs(
      [
        { label: 'A', value: 1 },
        { label: 'B', value: 3 },
      ],
      80,
      40,
    )
    expect(arcs).toHaveLength(2)
    expect(
      Math.round(arcs.reduce((total, arc) => total + arc.percent, 0)),
    ).toBe(100)
    expect(formatChartValue(25, 'percent')).toBe('25%')
  })

  it('renders labels, a data table, and a dash for missing values', () => {
    render(<GenerativeUiPart spec={chartSpec} />)
    expect(screen.getByText('Alokasi kredit paket')).toBeTruthy()
    expect(screen.getByText('Data ilustratif.')).toBeTruthy()
    const text = document.body.textContent ?? ''
    expect(text).toContain('Free')
    expect(text).toContain('100 kredit')
    expect(text).toContain('—')
  })

  it('shows real values in the tooltip on hover', () => {
    render(<GenerativeUiPart spec={chartSpec} />)
    const svg = document.querySelector('svg:not(.lucide)')
    if (!svg) throw new Error('missing svg')
    svg.getBoundingClientRect = () =>
      ({
        width: 520,
        height: 200,
        top: 0,
        left: 0,
        right: 520,
        bottom: 200,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect
    fireEvent.pointerMove(svg, { clientX: 60, clientY: 100 })
    const tooltip = screen.queryByRole('tooltip')
    expect(tooltip?.textContent).toContain('Free')
    expect(tooltip?.textContent).toContain('100 kredit')
  })
})

describe('composable controls', () => {
  const controlsSpec = validSpec({
    version: 1,
    id: 'controls',
    initialState: {
      name: '',
      plan: 'free',
      segment: 'monthly',
      enabled: false,
      size: 3,
      tab: 'one',
    },
    root: {
      type: 'Stack',
      id: 'root',
      children: [
        {
          type: 'Input',
          id: 'name',
          props: { label: 'Nama', bind: 'name', required: true },
        },
        {
          type: 'Select',
          id: 'plan',
          props: {
            label: 'Paket',
            bind: 'plan',
            options: [
              { value: 'free', label: 'Free' },
              { value: 'pro', label: 'Pro' },
            ],
          },
        },
        {
          type: 'RadioGroup',
          id: 'plan-radio',
          props: {
            label: 'Radio paket',
            bind: 'plan',
            options: [
              { value: 'free', label: 'Free' },
              { value: 'pro', label: 'Pro' },
            ],
          },
        },
        {
          type: 'SegmentedControl',
          id: 'segment',
          props: {
            label: 'Siklus',
            bind: 'segment',
            options: [
              { value: 'monthly', label: 'Bulanan' },
              { value: 'yearly', label: 'Tahunan' },
            ],
          },
        },
        {
          type: 'Toggle',
          id: 'enabled',
          props: { label: 'Aktifkan', bind: 'enabled' },
        },
        {
          type: 'Slider',
          id: 'size',
          props: { label: 'Ukuran', bind: 'size', min: 1, max: 10 },
        },
        {
          type: 'Tabs',
          id: 'tabs',
          props: { bind: 'tab' },
          children: [
            {
              type: 'Tab',
              id: 'tab-one',
              props: { label: 'Satu', value: 'one' },
              children: [
                { type: 'Text', id: 'one-text', props: { text: 'Panel satu' } },
              ],
            },
            {
              type: 'Tab',
              id: 'tab-two',
              props: { label: 'Dua', value: 'two' },
              children: [
                { type: 'Text', id: 'two-text', props: { text: 'Panel dua' } },
              ],
            },
          ],
        },
        {
          type: 'Text',
          id: 'pro-note',
          props: { text: 'Paket Pro dipilih' },
          visible: { state: 'plan', equals: 'pro' },
        },
        {
          type: 'Text',
          id: 'yearly-note',
          props: { text: 'Siklus tahunan' },
          visible: { state: 'segment', equals: 'yearly' },
        },
        {
          type: 'Text',
          id: 'enabled-note',
          props: { text: 'Fitur aktif' },
          visible: { state: 'enabled', equals: true },
        },
      ],
    },
  })

  it('updates dependent content from select, radio, segmented, toggle, and slider', () => {
    render(<GenerativeUiPart spec={controlsSpec} />)
    expect(screen.queryByText('Paket Pro dipilih')).toBeNull()
    fireEvent.change(screen.getByLabelText('Paket'), {
      target: { value: 'pro' },
    })
    expect(screen.getByText('Paket Pro dipilih')).toBeTruthy()
    fireEvent.click(screen.getByRole('radio', { name: 'Free' }))
    expect(screen.queryByText('Paket Pro dipilih')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Tahunan' }))
    expect(screen.getByText('Siklus tahunan')).toBeTruthy()
    const toggle = screen.getByRole('switch', { name: 'Aktifkan' })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('Fitur aktif')).toBeTruthy()
    const slider = screen.getByLabelText('Ukuran')
    fireEvent.change(slider, { target: { value: '7' } })
    expect(slider).toHaveProperty('value', '7')
  })

  it('validates required text and switches tabs with the keyboard', () => {
    render(<GenerativeUiPart spec={controlsSpec} />)
    const input = screen.getByLabelText('Nama')
    fireEvent.blur(input)
    expect(screen.getByText('Wajib diisi.')).toBeTruthy()
    expect(screen.getByText('Panel satu')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Dua' }))
    expect(screen.getByText('Panel dua')).toBeTruthy()
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Dua' }), {
      key: 'ArrowLeft',
    })
    expect(screen.getByText('Panel satu')).toBeTruthy()
  })
})

describe('acceptance scenarios (fixtures)', () => {
  it('A: checking and unchecking updates checklist progress', () => {
    render(<GenerativeUiPart spec={checklistSpec} />)
    const build = screen.getByRole('checkbox', { name: /Build aplikasi/ })
    fireEvent.click(build)
    expect(screen.getByText('1/3 selesai')).toBeTruthy()
    fireEvent.click(build)
    expect(screen.getByText('0/3 selesai')).toBeTruthy()
  })

  it('B: a five-question quiz scores and restarts', () => {
    const questions = Array.from({ length: 5 }, (_, index) => ({
      id: `q-${index}`,
      prompt: `Pertanyaan ${index + 1}`,
      type: 'single' as const,
      options: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
      correct: ['a'],
    }))
    const spec = validSpec({
      version: 1,
      id: 'five-question-quiz',
      root: {
        type: 'Quiz',
        id: 'quiz',
        props: { title: 'React fundamentals', questions },
      },
    })
    render(<GenerativeUiPart spec={spec} />)
    for (let index = 0; index < 5; index++) {
      expect(screen.getByText(`Pertanyaan ${index + 1}`)).toBeTruthy()
      fireEvent.click(screen.getByRole('radio', { name: 'A' }))
      if (index < 4) {
        fireEvent.click(screen.getByRole('button', { name: 'Berikutnya' }))
      }
    }
    fireEvent.click(screen.getByRole('button', { name: 'Lihat skor' }))
    expect(screen.getByText('5 dari 5 benar (100%)')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Ulangi kuis' }))
    expect(screen.getByText('Pertanyaan 1')).toBeTruthy()
  })

  it('C: a discount calculator recomputes from inputs and sliders', () => {
    render(<GenerativeUiPart spec={discountSpec} />)
    expect(document.body.textContent).toContain('180.000')
    fireEvent.change(screen.getByLabelText('Harga'), {
      target: { value: '300000' },
    })
    expect(document.body.textContent).toContain('270.000')
    fireEvent.change(screen.getByLabelText('Diskon'), {
      target: { value: '20' },
    })
    expect(document.body.textContent).toContain('240.000')
    fireEvent.change(screen.getByLabelText('Harga'), {
      target: { value: '' },
    })
    expect(document.body.textContent).toContain('240.000')
    expect(screen.getByText('Wajib diisi.')).toBeTruthy()
  })

  it('D: a chart exposes accurate values and a dash for missing data', () => {
    render(<GenerativeUiPart spec={chartSpec} />)
    const text = document.body.textContent ?? ''
    expect(text).toContain('Free')
    expect(text).toContain('100 kredit')
    expect(text).toContain('500 kredit')
    expect(text).toContain('—')
    expect(
      document.querySelector('svg:not(.lucide)')?.getAttribute('width'),
    ).toBe('100%')
  })

  it('E: a structured table sorts and filters the supplied rows', () => {
    render(<GenerativeUiPart spec={tableSpec} />)
    fireEvent.click(screen.getByRole('button', { name: /Model/ }))
    const sorted = document.body.textContent ?? ''
    expect(sorted.indexOf('Alpha')).toBeLessThan(sorted.indexOf('Beta'))
    fireEvent.change(screen.getByLabelText('Filter Perbandingan paket'), {
      target: { value: 'gamma' },
    })
    expect(screen.queryByText('Alpha')).toBeNull()
    expect(screen.getByText('Gamma')).toBeTruthy()
  })

  it('F: a declarative preview switches locally without network or account writes', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const spec = validSpec({
      version: 1,
      id: 'billing-preview',
      initialState: { view: 'plan', saved: false },
      root: {
        type: 'Container',
        id: 'preview',
        props: { background: 'paper', padding: 'md' },
        children: [
          {
            type: 'Heading',
            id: 'title',
            props: { text: 'Pratinjau tagihan' },
          },
          {
            type: 'Caption',
            id: 'note',
            props: {
              text: 'Pratinjau ilustratif — bukan antarmuka ZonaLLM sebenarnya.',
            },
          },
          {
            type: 'Tabs',
            id: 'tabs',
            props: { bind: 'view' },
            children: [
              {
                type: 'Tab',
                id: 'tab-plan',
                props: { label: 'Paket', value: 'plan' },
                children: [
                  {
                    type: 'Grid',
                    id: 'plan-grid',
                    props: { columns: 2 },
                    children: [
                      {
                        type: 'Metric',
                        id: 'plan-metric',
                        props: { label: 'Paket', value: 'Pro' },
                      },
                      {
                        type: 'Metric',
                        id: 'bill-metric',
                        props: { label: 'Tagihan', value: 'Rp99.000' },
                      },
                    ],
                  },
                ],
              },
              {
                type: 'Tab',
                id: 'tab-usage',
                props: { label: 'Penggunaan', value: 'usage' },
                children: [
                  {
                    type: 'Table',
                    id: 'usage-table',
                    props: {
                      columns: [{ label: 'Metrik' }, { label: 'Nilai' }],
                      rows: [['Kredit', 1000]],
                    },
                  },
                ],
              },
            ],
          },
          {
            type: 'Button',
            id: 'save',
            props: {
              label: 'Simulasikan simpan',
              action: { type: 'setState', path: 'saved', value: true },
            },
          },
          {
            type: 'Status',
            id: 'saved-status',
            props: {
              label: 'Simulasi tersimpan secara lokal',
              tone: 'success',
            },
            visible: { state: 'saved', equals: true },
          },
        ],
      },
    })
    render(<GenerativeUiPart spec={spec} />)
    expect(screen.getByText('Pro')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: 'Penggunaan' }))
    expect(screen.getByText('Kredit')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Simulasikan simpan' }))
    expect(screen.getByText('Simulasi tersimpan secara lokal')).toBeTruthy()
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it('G: mixed markdown, calculator, and chart keep order and independent state', () => {
    const content = `Sebelum.\n\n\`\`\`zona-ui\n${JSON.stringify(discountSpec)}\n\`\`\`\n\nDi antara.\n\n\`\`\`zona-ui\n${JSON.stringify(chartSpec)}\n\`\`\`\n\nSesudah.`
    const parsed = parseResponseParts(content)
    expect(parsed.parts.map((part) => part.kind)).toEqual([
      'text',
      'ui',
      'text',
      'ui',
      'text',
    ])
    render(
      <AssistantContent
        content={content}
        contentParts={normalizeResponseParts(parsed.parts) ?? undefined}
        isStreaming={false}
        storageKey="acceptance:g"
        renderMarkdown={(text) => <p>{text}</p>}
      />,
    )
    const text = document.body.textContent ?? ''
    expect(text.indexOf('Sebelum.')).toBeLessThan(
      text.indexOf('Kalkulator diskon'),
    )
    expect(text.indexOf('Kalkulator diskon')).toBeLessThan(
      text.indexOf('Di antara.'),
    )
    expect(text.indexOf('Di antara.')).toBeLessThan(
      text.indexOf('Alokasi kredit paket'),
    )
    fireEvent.change(screen.getByLabelText('Harga'), {
      target: { value: '400000' },
    })
    expect(document.body.textContent).toContain('360.000')
    expect(screen.getByText('Alokasi kredit paket')).toBeTruthy()
    expect(screen.getByText('Sesudah.')).toBeTruthy()
  })

  it('H: compare-style columns keep quiz and checklist state isolated', () => {
    render(
      <div>
        <GenerativeUiPart spec={quizSpec} />
        <GenerativeUiPart spec={checklistSpec} />
      </div>,
    )
    fireEvent.click(screen.getByRole('radio', { name: 'Sintaks mirip HTML' }))
    expect(screen.getByText('0/3 selesai')).toBeTruthy()
    fireEvent.click(screen.getByRole('checkbox', { name: /Build aplikasi/ }))
    expect(screen.getByText('1/3 selesai')).toBeTruthy()
    expect(screen.getByText('Jawaban benar.')).toBeTruthy()
  })

  it('I: invalid specifications fall back without crashing the conversation', () => {
    const invalid = {
      version: 1,
      id: 'invalid-chart',
      root: {
        type: 'Chart',
        id: 'chart',
        props: {
          kind: 'bar',
          categories: ['A', 'B'],
          series: [{ name: 'S', values: [1] }],
        },
      },
    }
    render(
      <AssistantContent
        content={`Sebelum.\n\n\`\`\`zona-ui\n${JSON.stringify(invalid)}\n\`\`\`\n\nSesudah.`}
        isStreaming={false}
        storageKey="acceptance:i"
        renderMarkdown={(text) => <p>{text}</p>}
      />,
    )
    expect(screen.getByText('Sebelum.')).toBeTruthy()
    expect(screen.getByText('Sesudah.')).toBeTruthy()
    expect(screen.getByRole('note').textContent).toBe(
      'Komponen tidak dapat ditampilkan.',
    )
  })

  it('J: history restoration re-renders persisted chart parts', () => {
    const content = `Sebelum.\n\n\`\`\`zona-ui\n${JSON.stringify(chartSpec)}\n\`\`\`\n\nSesudah.`
    const parts = normalizeResponseParts(parseResponseParts(content).parts)
    const hydrated = hydrateMessages([
      {
        id: 'message-g3',
        role: 'assistant',
        content,
        generationRuns: [
          {
            id: 'run-g3',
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
        storageKey="acceptance:j"
        renderMarkdown={(text) => <p>{text}</p>}
      />,
    )
    expect(screen.getByText('Alokasi kredit paket')).toBeTruthy()
    expect(screen.getByText('Sebelum.')).toBeTruthy()
    expect(screen.getByText('Sesudah.')).toBeTruthy()
  })
})
