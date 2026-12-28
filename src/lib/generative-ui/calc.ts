import { z } from 'zod'

export const CALC_LIMITS = {
  maxDepth: 12,
  maxNodesPerExpression: 60,
  maxTotalNodes: 300,
  maxDerivedKeys: 12,
  maxAggregateValues: 12,
  maxLogicalValues: 6,
  maxRoundDigits: 4,
  maxPowExponent: 12,
  maxTextLiteralLength: 500,
} as const

export type CalcBinaryOp =
  | 'add'
  | 'sub'
  | 'mul'
  | 'div'
  | 'mod'
  | 'min'
  | 'max'
  | 'pow'

export type CalcCompareOp = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte'

export type CalcAggregateOp = 'sum' | 'avg' | 'min' | 'max' | 'count'

export type CalcFormatStyle = 'number' | 'currency' | 'percent'

export type CalcExpression =
  | { type: 'literal'; value: number | string | boolean }
  | { type: 'ref'; key: string }
  | {
      type: 'binary'
      op: CalcBinaryOp
      left: CalcExpression
      right: CalcExpression
    }
  | { type: 'round'; value: CalcExpression; digits?: number }
  | { type: 'abs'; value: CalcExpression }
  | { type: 'sqrt'; value: CalcExpression }
  | { type: 'percent'; value: CalcExpression; of: CalcExpression }
  | {
      type: 'compare'
      op: CalcCompareOp
      left: CalcExpression
      right: CalcExpression
    }
  | {
      type: 'logical'
      op: 'and' | 'or'
      values: CalcExpression[]
    }
  | { type: 'not'; value: CalcExpression }
  | {
      type: 'conditional'
      condition: CalcExpression
      consequent: CalcExpression
      alternate: CalcExpression
    }
  | { type: 'aggregate'; op: CalcAggregateOp; values: CalcExpression[] }
  | {
      type: 'format'
      value: CalcExpression
      formatStyle: CalcFormatStyle
      currency?: 'IDR' | 'USD'
      digits?: number
      locale?: 'id-ID' | 'en-US'
    }

const finiteNumberSchema = z
  .number()
  .refine(Number.isFinite, 'Number must be finite')

const numericLiteralSchema = z.union([
  finiteNumberSchema,
  z
    .string()
    .regex(/^-?(?:\d+\.?\d*|\.\d+)$/, 'Invalid numeric literal')
    .transform(Number)
    .refine(Number.isFinite, 'Number must be finite'),
])

const calcKeySchema = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/, 'Invalid reference key')

const calcDigitsSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
])

const calcBinaryOpSchema = z.enum([
  'add',
  'sub',
  'mul',
  'div',
  'mod',
  'min',
  'max',
  'pow',
])

const calcCompareOpSchema = z.enum(['eq', 'neq', 'gt', 'gte', 'lt', 'lte'])

const calcAggregateOpSchema = z.enum(['sum', 'avg', 'min', 'max', 'count'])

const calcFormatStyleSchema = z.enum(['number', 'currency', 'percent'])

const calcLiteralValueSchema = z.union([
  numericLiteralSchema,
  z.boolean(),
  z.string().max(CALC_LIMITS.maxTextLiteralLength),
])

function calcLiteralSchema() {
  return z
    .object({ type: z.literal('literal'), value: calcLiteralValueSchema })
    .strict()
}

function calcRefSchema() {
  return z.object({ type: z.literal('ref'), key: calcKeySchema }).strict()
}

function calcRoundSchema() {
  return z
    .object({
      type: z.literal('round'),
      value: calcExpressionSchema,
      digits: calcDigitsSchema.optional(),
    })
    .strict()
}

function calcAbsSchema() {
  return z
    .object({ type: z.literal('abs'), value: calcExpressionSchema })
    .strict()
}

function calcSqrtSchema() {
  return z
    .object({ type: z.literal('sqrt'), value: calcExpressionSchema })
    .strict()
}

function calcPercentSchema() {
  return z
    .object({
      type: z.literal('percent'),
      value: calcExpressionSchema,
      of: calcExpressionSchema,
    })
    .strict()
}

function calcBinarySchema() {
  return z
    .object({
      type: z.literal('binary'),
      op: calcBinaryOpSchema,
      left: calcExpressionSchema,
      right: calcExpressionSchema,
    })
    .strict()
}

function calcCompareSchema() {
  return z
    .object({
      type: z.literal('compare'),
      op: calcCompareOpSchema,
      left: calcExpressionSchema,
      right: calcExpressionSchema,
    })
    .strict()
}

function calcLogicalSchema() {
  return z
    .object({
      type: z.literal('logical'),
      op: z.enum(['and', 'or']),
      values: z
        .array(calcExpressionSchema)
        .min(2)
        .max(CALC_LIMITS.maxLogicalValues),
    })
    .strict()
}

function calcNotSchema() {
  return z
    .object({ type: z.literal('not'), value: calcExpressionSchema })
    .strict()
}

function calcConditionalSchema() {
  return z
    .object({
      type: z.literal('conditional'),
      condition: calcExpressionSchema,
      consequent: calcExpressionSchema,
      alternate: calcExpressionSchema,
    })
    .strict()
}

function calcAggregateSchema() {
  return z
    .object({
      type: z.literal('aggregate'),
      op: calcAggregateOpSchema,
      values: z
        .array(calcExpressionSchema)
        .min(1)
        .max(CALC_LIMITS.maxAggregateValues),
    })
    .strict()
}

function calcFormatSchema() {
  return z
    .object({
      type: z.literal('format'),
      value: calcExpressionSchema,
      formatStyle: calcFormatStyleSchema,
      currency: z.enum(['IDR', 'USD']).optional(),
      digits: calcDigitsSchema.optional(),
      locale: z.enum(['id-ID', 'en-US']).optional(),
    })
    .strict()
}

export const calcExpressionSchema: z.ZodType<CalcExpression> = z.lazy(() =>
  z.discriminatedUnion('type', [
    calcLiteralSchema(),
    calcRefSchema(),
    calcRoundSchema(),
    calcAbsSchema(),
    calcSqrtSchema(),
    calcPercentSchema(),
    calcBinarySchema(),
    calcCompareSchema(),
    calcLogicalSchema(),
    calcNotSchema(),
    calcConditionalSchema(),
    calcAggregateSchema(),
    calcFormatSchema(),
  ]),
)

export type CalcValue = number | boolean | string

export type CalcErrorCode =
  | 'missing-ref'
  | 'invalid-number'
  | 'division-by-zero'
  | 'non-finite'
  | 'invalid-operation'
  | 'too-complex'
  | 'circular-reference'

export type CalcResult =
  | { ok: true; value: CalcValue }
  | { ok: false; error: CalcErrorCode }

export type CalcResolver = (key: string) => CalcValue | undefined

const fail = (error: CalcErrorCode): CalcResult => ({ ok: false, error })

function toNumber(value: CalcValue | undefined): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed.length === 0) return null
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function isTruthy(value: CalcValue): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  const trimmed = value.trim().toLowerCase()
  return trimmed.length > 0 && trimmed !== 'false' && trimmed !== '0'
}

function numericResult(value: number): CalcResult {
  return Number.isFinite(value) ? { ok: true, value } : fail('non-finite')
}

function roundTo(value: number, digits: number): number {
  const factor = 10 ** digits
  return Math.round((value + Number.EPSILON) * factor) / factor
}

export function formatCalcNumber(
  value: number,
  options: {
    style: CalcFormatStyle
    currency?: 'IDR' | 'USD'
    digits?: number
    locale?: 'id-ID' | 'en-US'
  },
): string {
  if (!Number.isFinite(value)) return '—'
  const locale = options.locale ?? 'id-ID'
  try {
    if (options.style === 'currency') {
      const currency = options.currency ?? 'IDR'
      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        minimumFractionDigits: options.digits ?? (currency === 'IDR' ? 0 : 2),
        maximumFractionDigits: options.digits ?? (currency === 'IDR' ? 0 : 2),
      }).format(value)
    }
    if (options.style === 'percent') {
      return new Intl.NumberFormat(locale, {
        style: 'percent',
        minimumFractionDigits: options.digits,
        maximumFractionDigits: options.digits ?? 2,
      }).format(value)
    }
    return new Intl.NumberFormat(locale, {
      maximumFractionDigits: options.digits ?? 2,
    }).format(value)
  } catch {
    return String(value)
  }
}

function evaluateNode(
  expr: CalcExpression,
  resolve: CalcResolver,
  budget: { remaining: number },
): CalcResult {
  budget.remaining -= 1
  if (budget.remaining < 0) return fail('too-complex')

  switch (expr.type) {
    case 'literal':
      return { ok: true, value: expr.value }
    case 'ref': {
      const value = resolve(expr.key)
      if (value === undefined) return fail('missing-ref')
      return { ok: true, value }
    }
    case 'round': {
      const inner = evaluateNode(expr.value, resolve, budget)
      if (!inner.ok) return inner
      const numeric = toNumber(inner.value)
      if (numeric === null) return fail('invalid-number')
      return numericResult(roundTo(numeric, expr.digits ?? 0))
    }
    case 'abs': {
      const inner = evaluateNode(expr.value, resolve, budget)
      if (!inner.ok) return inner
      const numeric = toNumber(inner.value)
      if (numeric === null) return fail('invalid-number')
      return numericResult(Math.abs(numeric))
    }
    case 'sqrt': {
      const inner = evaluateNode(expr.value, resolve, budget)
      if (!inner.ok) return inner
      const numeric = toNumber(inner.value)
      if (numeric === null) return fail('invalid-number')
      if (numeric < 0) return fail('invalid-operation')
      return numericResult(Math.sqrt(numeric))
    }
    case 'percent': {
      const part = evaluateNode(expr.value, resolve, budget)
      if (!part.ok) return part
      const whole = evaluateNode(expr.of, resolve, budget)
      if (!whole.ok) return whole
      const partNumber = toNumber(part.value)
      const wholeNumber = toNumber(whole.value)
      if (partNumber === null || wholeNumber === null) {
        return fail('invalid-number')
      }
      return numericResult((partNumber / 100) * wholeNumber)
    }
    case 'binary': {
      const left = evaluateNode(expr.left, resolve, budget)
      if (!left.ok) return left
      const right = evaluateNode(expr.right, resolve, budget)
      if (!right.ok) return right
      const a = toNumber(left.value)
      const b = toNumber(right.value)
      if (a === null || b === null) return fail('invalid-number')
      switch (expr.op) {
        case 'add':
          return numericResult(a + b)
        case 'sub':
          return numericResult(a - b)
        case 'mul':
          return numericResult(a * b)
        case 'div':
          if (b === 0) return fail('division-by-zero')
          return numericResult(a / b)
        case 'mod':
          if (b === 0) return fail('division-by-zero')
          return numericResult(a % b)
        case 'min':
          return numericResult(Math.min(a, b))
        case 'max':
          return numericResult(Math.max(a, b))
        case 'pow':
          if (Math.abs(b) > CALC_LIMITS.maxPowExponent) {
            return fail('invalid-operation')
          }
          return numericResult(a ** b)
        default:
          return fail('invalid-operation')
      }
    }
    case 'compare': {
      const left = evaluateNode(expr.left, resolve, budget)
      if (!left.ok) return left
      const right = evaluateNode(expr.right, resolve, budget)
      if (!right.ok) return right
      if (expr.op === 'eq' || expr.op === 'neq') {
        const leftNumber = toNumber(left.value)
        const rightNumber = toNumber(right.value)
        const equal =
          leftNumber !== null && rightNumber !== null
            ? leftNumber === rightNumber
            : left.value === right.value
        return { ok: true, value: expr.op === 'eq' ? equal : !equal }
      }
      const a = toNumber(left.value)
      const b = toNumber(right.value)
      if (a === null || b === null) return fail('invalid-operation')
      const result =
        expr.op === 'gt'
          ? a > b
          : expr.op === 'gte'
            ? a >= b
            : expr.op === 'lt'
              ? a < b
              : a <= b
      return { ok: true, value: result }
    }
    case 'logical': {
      const outcomes: boolean[] = []
      for (const item of expr.values) {
        const evaluated = evaluateNode(item, resolve, budget)
        if (!evaluated.ok) return evaluated
        outcomes.push(isTruthy(evaluated.value))
      }
      const result =
        expr.op === 'and' ? outcomes.every(Boolean) : outcomes.some(Boolean)
      return { ok: true, value: result }
    }
    case 'not': {
      const inner = evaluateNode(expr.value, resolve, budget)
      if (!inner.ok) return inner
      return { ok: true, value: !isTruthy(inner.value) }
    }
    case 'conditional': {
      const condition = evaluateNode(expr.condition, resolve, budget)
      if (!condition.ok) return condition
      return evaluateNode(
        isTruthy(condition.value) ? expr.consequent : expr.alternate,
        resolve,
        budget,
      )
    }
    case 'aggregate': {
      const numbers: number[] = []
      for (const item of expr.values) {
        const evaluated = evaluateNode(item, resolve, budget)
        if (!evaluated.ok) return evaluated
        const numeric = toNumber(evaluated.value)
        if (numeric === null) return fail('invalid-number')
        numbers.push(numeric)
      }
      if (expr.op === 'count') return numericResult(numbers.length)
      if (numbers.length === 0) return fail('invalid-operation')
      if (expr.op === 'sum') {
        return numericResult(numbers.reduce((total, item) => total + item, 0))
      }
      if (expr.op === 'avg') {
        return numericResult(
          numbers.reduce((total, item) => total + item, 0) / numbers.length,
        )
      }
      if (expr.op === 'min') return numericResult(Math.min(...numbers))
      return numericResult(Math.max(...numbers))
    }
    case 'format': {
      const inner = evaluateNode(expr.value, resolve, budget)
      if (!inner.ok) return inner
      const numeric = toNumber(inner.value)
      if (numeric === null) return fail('invalid-number')
      return {
        ok: true,
        value: formatCalcNumber(numeric, {
          style: expr.formatStyle,
          currency: expr.currency,
          digits: expr.digits,
          locale: expr.locale,
        }),
      }
    }
  }
}

export function evaluateCalcExpression(
  expr: CalcExpression,
  resolve: CalcResolver,
): CalcResult {
  return evaluateNode(expr, resolve, {
    remaining: CALC_LIMITS.maxNodesPerExpression + 1,
  })
}

export type CalcAnalysis = {
  nodes: number
  depth: number
  refs: string[]
}

export function analyzeCalcExpression(expr: CalcExpression): CalcAnalysis {
  const refs = new Set<string>()
  let nodes = 0
  let depth = 0

  const visit = (node: CalcExpression, currentDepth: number): void => {
    nodes += 1
    depth = Math.max(depth, currentDepth)
    switch (node.type) {
      case 'literal':
        return
      case 'ref':
        refs.add(node.key)
        return
      case 'round':
      case 'abs':
      case 'sqrt':
      case 'not':
        visit(node.value, currentDepth + 1)
        return
      case 'percent':
        visit(node.value, currentDepth + 1)
        visit(node.of, currentDepth + 1)
        return
      case 'binary':
      case 'compare':
        visit(node.left, currentDepth + 1)
        visit(node.right, currentDepth + 1)
        return
      case 'logical':
      case 'aggregate':
        for (const item of node.values) visit(item, currentDepth + 1)
        return
      case 'conditional':
        visit(node.condition, currentDepth + 1)
        visit(node.consequent, currentDepth + 1)
        visit(node.alternate, currentDepth + 1)
        return
      case 'format':
        visit(node.value, currentDepth + 1)
        return
    }
  }

  visit(expr, 1)
  return { nodes, depth, refs: [...refs] }
}

export type DerivedEvaluation = {
  values: Record<string, CalcValue>
  errors: Record<string, CalcErrorCode>
}

export function evaluateCalcDerived(
  derived: Record<string, CalcExpression> | undefined,
  state: Record<string, CalcValue>,
): DerivedEvaluation {
  const values: Record<string, CalcValue> = {}
  const errors: Record<string, CalcErrorCode> = {}
  if (!derived) return { values, errors }
  const source = derived

  const resolved: Record<string, CalcResult> = {}
  const visiting = new Set<string>()

  function compute(key: string): CalcResult {
    const cached = resolved[key]
    if (cached) return cached
    const expression = source[key]
    if (!expression) return fail('missing-ref')
    if (visiting.has(key)) return fail('circular-reference')
    visiting.add(key)
    const result = evaluateNode(expression, resolveWithDerived, {
      remaining: CALC_LIMITS.maxNodesPerExpression + 1,
    })
    visiting.delete(key)
    resolved[key] = result
    return result
  }

  function resolveWithDerived(key: string): CalcValue | undefined {
    if (Object.hasOwn(state, key)) return state[key]
    if (!Object.hasOwn(source, key)) return undefined
    const result = compute(key)
    return result.ok ? result.value : undefined
  }

  for (const key of Object.keys(source)) {
    const result = compute(key)
    if (result.ok) {
      values[key] = result.value
    } else {
      errors[key] = result.error
    }
  }

  return { values, errors }
}
