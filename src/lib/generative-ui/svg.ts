import { z } from 'zod'

export const SVG_LIMITS = {
  maxElements: 200,
  maxDepth: 12,
  maxPathLength: 2000,
  maxTextLength: 500,
  maxViewBox: 10000,
  maxCoordinate: 100000,
  maxRefs: 64,
} as const

const svgStatePathSchema = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/, 'Invalid SVG state key')

export const svgElementIdSchema = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/, 'Invalid SVG id')

const svgConditionSchema = z.union([
  z
    .object({
      state: svgStatePathSchema,
      equals: z.union([z.string().max(500), z.number(), z.boolean()]),
    })
    .strict(),
  z
    .object({
      state: svgStatePathSchema,
      notEquals: z.union([z.string().max(500), z.number(), z.boolean()]),
    })
    .strict(),
])

export type SvgCondition = z.infer<typeof svgConditionSchema>

const stateBindingSchema = z.object({ state: svgStatePathSchema }).strict()
const derivedBindingSchema = z.object({ derived: svgStatePathSchema }).strict()

const numericValueSchema = z.union([
  z.number().refine(Number.isFinite, 'Number must be finite'),
  stateBindingSchema,
  derivedBindingSchema,
])

const stringValueSchema = z.union([
  z.string().max(SVG_LIMITS.maxTextLength),
  stateBindingSchema,
  derivedBindingSchema,
])

export type SvgNumericValue = z.infer<typeof numericValueSchema>
export type SvgStringValue = z.infer<typeof stringValueSchema>

const transformSchema = z
  .object({
    translate: z
      .tuple([
        z.number().refine(Number.isFinite),
        z.number().refine(Number.isFinite),
      ])
      .optional(),
    rotate: z.number().refine(Number.isFinite).optional(),
    scale: z
      .union([
        z.number().refine(Number.isFinite),
        z.tuple([
          z.number().refine(Number.isFinite),
          z.number().refine(Number.isFinite),
        ]),
      ])
      .optional(),
  })
  .strict()

export type SvgTransform = z.infer<typeof transformSchema>

const SVG_TRANSFORM_STRING =
  /^(?:(?:translate|rotate|scale)\(\s*-?(?:\d+\.?\d*|\.\d+)(?:[\s,]+-?(?:\d+\.?\d*|\.\d+)){0,2}\s*\)\s*){1,6}$/

const svgTransformValueSchema = z.union([
  transformSchema,
  z.string().max(160).regex(SVG_TRANSFORM_STRING, 'Invalid SVG transform'),
])

export type SvgTransformValue = z.infer<typeof svgTransformValueSchema>

const SVG_POINTS_ARRAY_MAX = 64

const svgPointPairSchema = z
  .string()
  .max(64)
  .regex(
    /^-?(?:\d+\.?\d*|\.\d+)(?:[\s,]+-?(?:\d+\.?\d*|\.\d+))$/,
    'Invalid SVG point',
  )

const svgPointsItemSchema = z.union([numericValueSchema, svgPointPairSchema])

const svgPointsValueSchema = z.union([
  z.string().max(SVG_LIMITS.maxPathLength),
  z.array(svgPointsItemSchema).min(1).max(SVG_POINTS_ARRAY_MAX),
])

export type SvgPointsValue = z.infer<typeof svgPointsValueSchema>

const SVG_DASHARRAY = /^[0-9.,\s-]{1,64}$/

export const SVG_ELEMENT_TYPES = [
  'g',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'path',
  'text',
  'tspan',
  'defs',
  'clipPath',
  'marker',
  'linearGradient',
  'radialGradient',
  'stop',
] as const

export type SvgElementType = (typeof SVG_ELEMENT_TYPES)[number]

const svgPropsSchema = z
  .object({
    id: svgElementIdSchema.optional(),
    x: numericValueSchema.optional(),
    y: numericValueSchema.optional(),
    width: numericValueSchema.optional(),
    height: numericValueSchema.optional(),
    cx: numericValueSchema.optional(),
    cy: numericValueSchema.optional(),
    r: numericValueSchema.optional(),
    rx: numericValueSchema.optional(),
    ry: numericValueSchema.optional(),
    x1: numericValueSchema.optional(),
    y1: numericValueSchema.optional(),
    x2: numericValueSchema.optional(),
    y2: numericValueSchema.optional(),
    dx: numericValueSchema.optional(),
    dy: numericValueSchema.optional(),
    points: svgPointsValueSchema.optional(),
    d: z.string().max(SVG_LIMITS.maxPathLength).optional(),
    content: stringValueSchema.optional(),
    fill: stringValueSchema.optional(),
    stroke: stringValueSchema.optional(),
    strokeWidth: numericValueSchema.optional(),
    strokeDasharray: z
      .string()
      .regex(SVG_DASHARRAY, 'Invalid stroke dash array')
      .optional(),
    opacity: numericValueSchema.optional(),
    fillOpacity: numericValueSchema.optional(),
    strokeOpacity: numericValueSchema.optional(),
    strokeLinecap: z.enum(['butt', 'round', 'square']).optional(),
    strokeLinejoin: z.enum(['miter', 'round', 'bevel']).optional(),
    fillRule: z.enum(['nonzero', 'evenodd']).optional(),
    textAnchor: z.enum(['start', 'middle', 'end']).optional(),
    dominantBaseline: z
      .enum(['auto', 'middle', 'hanging', 'central', 'text-after-edge'])
      .optional(),
    fontSize: numericValueSchema.optional(),
    fontWeight: z
      .union([
        z.number().int().min(100).max(900),
        z.string().regex(/^[1-9]00$/, 'Invalid font weight'),
        z.enum(['normal', 'bold', 'bolder', 'lighter']),
      ])
      .optional(),
    transform: svgTransformValueSchema.optional(),
    rotation: numericValueSchema.optional(),
    rotateOrigin: z
      .tuple([
        z.number().refine(Number.isFinite),
        z.number().refine(Number.isFinite),
      ])
      .optional(),
    clipPath: z
      .string()
      .regex(/^#[a-zA-Z][a-zA-Z0-9_-]{0,47}$/)
      .optional(),
    markerStart: z
      .string()
      .regex(/^#[a-zA-Z][a-zA-Z0-9_-]{0,47}$/)
      .optional(),
    markerEnd: z
      .string()
      .regex(/^#[a-zA-Z][a-zA-Z0-9_-]{0,47}$/)
      .optional(),
    markerWidth: numericValueSchema.optional(),
    markerHeight: numericValueSchema.optional(),
    refX: numericValueSchema.optional(),
    refY: numericValueSchema.optional(),
    orient: z.enum(['auto', 'auto-start-reverse']).optional(),
    gradientUnits: z.enum(['objectBoundingBox', 'userSpaceOnUse']).optional(),
    offset: z.number().min(0).max(100).optional(),
    stopColor: stringValueSchema.optional(),
    stopOpacity: numericValueSchema.optional(),
  })
  .strict()

export type SvgProps = z.infer<typeof svgPropsSchema>

export type SvgNode = {
  type: SvgElementType
  id?: string
  visible?: SvgCondition
  props?: SvgProps
  children?: SvgNode[]
}

export const svgNodeSchema: z.ZodType<SvgNode> = z.lazy(() =>
  z
    .object({
      type: z.enum(SVG_ELEMENT_TYPES),
      id: svgElementIdSchema.optional(),
      visible: svgConditionSchema.optional(),
      props: svgPropsSchema.optional(),
      children: z.array(svgNodeSchema).max(SVG_LIMITS.maxElements).optional(),
    })
    .strict(),
)

const svgViewBoxSchema = z.union([
  z.tuple([
    z.number().min(1).max(SVG_LIMITS.maxViewBox),
    z.number().min(1).max(SVG_LIMITS.maxViewBox),
  ]),
  z.tuple([
    z.number().min(-SVG_LIMITS.maxCoordinate).max(SVG_LIMITS.maxCoordinate),
    z.number().min(-SVG_LIMITS.maxCoordinate).max(SVG_LIMITS.maxCoordinate),
    z.number().min(1).max(SVG_LIMITS.maxViewBox),
    z.number().min(1).max(SVG_LIMITS.maxViewBox),
  ]),
])

export const svgDocumentSchema = z
  .object({
    viewBox: svgViewBoxSchema,
    elements: z.array(svgNodeSchema).min(1).max(SVG_LIMITS.maxElements),
    title: z.string().max(200).optional(),
    description: z.string().max(300).optional(),
    background: z.enum(['none', 'paper', 'surface']).optional(),
  })
  .strict()

export type SvgDocument = z.infer<typeof svgDocumentSchema>

export function normalizeSvgViewBox(viewBox: SvgDocument['viewBox']): {
  minX: number
  minY: number
  width: number
  height: number
} {
  if (viewBox.length === 4) {
    return {
      minX: viewBox[0],
      minY: viewBox[1],
      width: viewBox[2],
      height: viewBox[3],
    }
  }
  return { minX: 0, minY: 0, width: viewBox[0], height: viewBox[1] }
}

export const SVG_NUMERIC_PROPS = new Set([
  'x',
  'y',
  'width',
  'height',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'x1',
  'y1',
  'x2',
  'y2',
  'dx',
  'dy',
  'strokeWidth',
  'opacity',
  'fillOpacity',
  'strokeOpacity',
  'fontSize',
  'rotation',
  'markerWidth',
  'markerHeight',
  'refX',
  'refY',
  'stopOpacity',
])

export const SVG_STRING_PROPS = new Set([
  'content',
  'fill',
  'stroke',
  'stopColor',
])

const ELEMENT_PROPS: Record<SvgElementType, ReadonlySet<string>> = {
  g: new Set([
    'id',
    'fill',
    'stroke',
    'strokeWidth',
    'opacity',
    'fontSize',
    'fontWeight',
    'textAnchor',
    'dominantBaseline',
    'transform',
    'rotation',
    'rotateOrigin',
    'clipPath',
  ]),
  rect: new Set([
    'id',
    'x',
    'y',
    'width',
    'height',
    'rx',
    'ry',
    'fill',
    'stroke',
    'strokeWidth',
    'strokeDasharray',
    'opacity',
    'fillOpacity',
    'strokeOpacity',
    'transform',
    'rotation',
    'rotateOrigin',
    'clipPath',
  ]),
  circle: new Set([
    'id',
    'cx',
    'cy',
    'r',
    'fill',
    'stroke',
    'strokeWidth',
    'strokeDasharray',
    'opacity',
    'fillOpacity',
    'strokeOpacity',
    'transform',
    'rotation',
    'rotateOrigin',
    'clipPath',
  ]),
  ellipse: new Set([
    'id',
    'cx',
    'cy',
    'rx',
    'ry',
    'fill',
    'stroke',
    'strokeWidth',
    'strokeDasharray',
    'opacity',
    'fillOpacity',
    'strokeOpacity',
    'transform',
    'rotation',
    'rotateOrigin',
    'clipPath',
  ]),
  line: new Set([
    'id',
    'x1',
    'y1',
    'x2',
    'y2',
    'stroke',
    'strokeWidth',
    'strokeDasharray',
    'strokeLinecap',
    'opacity',
    'strokeOpacity',
    'markerStart',
    'markerEnd',
    'transform',
    'clipPath',
  ]),
  polyline: new Set([
    'id',
    'points',
    'fill',
    'stroke',
    'strokeWidth',
    'strokeDasharray',
    'strokeLinecap',
    'strokeLinejoin',
    'opacity',
    'fillOpacity',
    'strokeOpacity',
    'markerStart',
    'markerEnd',
    'transform',
    'rotation',
    'rotateOrigin',
    'clipPath',
  ]),
  polygon: new Set([
    'id',
    'points',
    'fill',
    'stroke',
    'strokeWidth',
    'strokeDasharray',
    'strokeLinejoin',
    'opacity',
    'fillOpacity',
    'strokeOpacity',
    'transform',
    'rotation',
    'rotateOrigin',
    'clipPath',
  ]),
  path: new Set([
    'id',
    'd',
    'fill',
    'fillRule',
    'stroke',
    'strokeWidth',
    'strokeDasharray',
    'strokeLinecap',
    'strokeLinejoin',
    'opacity',
    'fillOpacity',
    'strokeOpacity',
    'markerStart',
    'markerEnd',
    'transform',
    'rotation',
    'rotateOrigin',
    'clipPath',
  ]),
  text: new Set([
    'id',
    'x',
    'y',
    'content',
    'fill',
    'stroke',
    'strokeWidth',
    'opacity',
    'fontSize',
    'fontWeight',
    'textAnchor',
    'dominantBaseline',
    'transform',
    'rotation',
    'rotateOrigin',
    'clipPath',
  ]),
  tspan: new Set([
    'id',
    'x',
    'y',
    'dx',
    'dy',
    'content',
    'fill',
    'fontSize',
    'fontWeight',
    'textAnchor',
    'dominantBaseline',
  ]),
  defs: new Set(['id']),
  clipPath: new Set(['id']),
  marker: new Set([
    'id',
    'markerWidth',
    'markerHeight',
    'refX',
    'refY',
    'orient',
  ]),
  linearGradient: new Set(['id', 'x1', 'y1', 'x2', 'y2', 'gradientUnits']),
  radialGradient: new Set(['id', 'cx', 'cy', 'r', 'gradientUnits']),
  stop: new Set(['offset', 'stopColor', 'stopOpacity']),
}

const SHAPE_TYPES = new Set<SvgElementType>([
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'path',
])

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
const RGB_COLOR =
  /^rgba?\(\s*\d{1,3}(?:\.\d+)?%?\s*,\s*\d{1,3}(?:\.\d+)?%?\s*,\s*\d{1,3}(?:\.\d+)?%?\s*(?:,\s*(?:0|1|0?\.\d+)\s*)?\)$/
const HSL_COLOR =
  /^hsla?\(\s*\d{1,3}(?:\.\d+)?\s*,\s*\d{1,3}%\s*,\s*\d{1,3}%\s*(?:,\s*(?:0|1|0?\.\d+)\s*)?\)$/
const INTERNAL_REF = /^url\(#([a-zA-Z][a-zA-Z0-9_-]{0,47})\)$/
const CSS_VAR_COLOR = /^var\(--[a-z0-9-]{1,40}\)$/
const PATH_DATA = /^[MmZzLlHhVvCcSsQqTtAa0-9eE.,\s+-]+$/
const POINTS_DATA = /^[0-9eE.,\s+-]+$/

export function isSafeSvgColor(value: string): boolean {
  return (
    HEX_COLOR.test(value) ||
    RGB_COLOR.test(value) ||
    HSL_COLOR.test(value) ||
    CSS_VAR_COLOR.test(value) ||
    value === 'none' ||
    value === 'transparent' ||
    value === 'currentColor' ||
    value === 'white' ||
    value === 'black'
  )
}

export function isInternalSvgRef(value: string): boolean {
  return INTERNAL_REF.test(value)
}

export function svgRefId(value: string): string | null {
  return INTERNAL_REF.exec(value)?.[1] ?? null
}

export type SvgValidationResult =
  | { ok: true; ids: Set<string> }
  | { ok: false; reason: string }

function numberFrom(value: SvgNumericValue | undefined): number | null {
  return typeof value === 'number' ? value : null
}

function checkNumericRanges(
  type: SvgElementType,
  props: SvgProps,
): string | null {
  const limit = (name: keyof SvgProps, min: number, max: number) => {
    const raw = props[name]
    const value = numberFrom(
      typeof raw === 'number' || raw === undefined ? raw : undefined,
    )
    if (value !== null && (value < min || value > max)) return name
    return null
  }
  const bounded: Array<[keyof SvgProps, number, number]> = [
    ['opacity', 0, 1],
    ['fillOpacity', 0, 1],
    ['strokeOpacity', 0, 1],
    ['strokeWidth', 0, 100],
    ['fontSize', 1, 200],
    ['r', 0, SVG_LIMITS.maxCoordinate],
    ['rx', 0, SVG_LIMITS.maxCoordinate],
    ['ry', 0, SVG_LIMITS.maxCoordinate],
    ['width', 0, SVG_LIMITS.maxCoordinate],
    ['height', 0, SVG_LIMITS.maxCoordinate],
    ['markerWidth', 1, 100],
    ['markerHeight', 1, 100],
  ]
  for (const [name, min, max] of bounded) {
    const invalid = limit(name, min, max)
    if (invalid) return `svg-${String(invalid)}-range`
  }
  for (const name of ['x', 'y', 'cx', 'cy', 'x1', 'y1', 'x2', 'y2'] as const) {
    const raw = props[name]
    if (typeof raw === 'number' && Math.abs(raw) > SVG_LIMITS.maxCoordinate) {
      return 'svg-coordinate-range'
    }
  }
  if (type === 'stop') {
    const offset = props.offset
    if (offset !== undefined && (offset < 0 || offset > 100)) {
      return 'svg-offset-range'
    }
  }
  return null
}

function checkChildren(
  type: SvgElementType,
  children: SvgNode[],
): string | null {
  if (children.length === 0) return null
  if (SHAPE_TYPES.has(type) || type === 'stop') return 'svg-invalid-children'
  if (type === 'defs') {
    return children.every((child) =>
      ['clipPath', 'marker', 'linearGradient', 'radialGradient'].includes(
        child.type,
      ),
    )
      ? null
      : 'svg-invalid-children'
  }
  if (type === 'clipPath' || type === 'marker') {
    return children.every(
      (child) => SHAPE_TYPES.has(child.type) || child.type === 'g',
    )
      ? null
      : 'svg-invalid-children'
  }
  if (type === 'linearGradient' || type === 'radialGradient') {
    return children.every((child) => child.type === 'stop')
      ? null
      : 'svg-invalid-children'
  }
  if (type === 'text' || type === 'tspan') {
    return children.every((child) => child.type === 'tspan')
      ? null
      : 'svg-invalid-children'
  }
  if (type === 'g') return null
  return 'svg-invalid-children'
}

export function validateSvgDocument(doc: SvgDocument): SvgValidationResult {
  const ids = new Map<string, SvgElementType>()
  const refs: Array<{ value: string; kind: 'clip' | 'marker' | 'paint' }> = []
  let count = 0

  const visit = (node: SvgNode, depth: number): string | null => {
    count += 1
    if (count > SVG_LIMITS.maxElements) return 'svg-too-many-elements'
    if (depth > SVG_LIMITS.maxDepth) return 'svg-nesting-too-deep'
    if (!SVG_ELEMENT_TYPES.includes(node.type)) return 'svg-unsupported-element'
    const props = node.props ?? {}
    const allowed = ELEMENT_PROPS[node.type]
    for (const key of Object.keys(props)) {
      if (!allowed.has(key)) return 'svg-unsupported-prop'
    }
    if (node.id && props.id && node.id !== props.id) {
      return 'svg-conflicting-id'
    }
    const elementId = node.id ?? props.id
    if (elementId) {
      if (ids.has(elementId)) return 'svg-duplicate-id'
      ids.set(elementId, node.type)
    }
    const rangeError = checkNumericRanges(node.type, props)
    if (rangeError) return rangeError
    if (props.d && !PATH_DATA.test(props.d)) return 'svg-invalid-path'
    if (typeof props.points === 'string') {
      if (!POINTS_DATA.test(props.points)) return 'svg-invalid-points'
      const numbers = props.points.trim().split(/[\s,]+/)
      if (numbers.length < 2 || numbers.length % 2 !== 0) {
        return 'svg-invalid-points'
      }
    }
    if (Array.isArray(props.points)) {
      let coordinates = 0
      for (const item of props.points) {
        if (typeof item === 'string') {
          coordinates += 2
        } else {
          coordinates += 1
          if (
            typeof item === 'number' &&
            Math.abs(item) > SVG_LIMITS.maxCoordinate
          ) {
            return 'svg-invalid-points'
          }
        }
      }
      if (coordinates < 2 || coordinates % 2 !== 0) {
        return 'svg-invalid-points'
      }
    }
    if (
      typeof props.content === 'string' &&
      props.content.length > SVG_LIMITS.maxTextLength
    ) {
      return 'svg-text-too-long'
    }
    if (props.transform && typeof props.transform !== 'string') {
      const values = [
        ...(props.transform.translate ?? []),
        ...(typeof props.transform.scale === 'number'
          ? [props.transform.scale]
          : (props.transform.scale ?? [])),
        props.transform.rotate ?? 0,
      ]
      if (values.some((value) => Math.abs(value) > SVG_LIMITS.maxCoordinate)) {
        return 'svg-transform-range'
      }
    }
    if (typeof props.transform === 'string') {
      const numbers = props.transform.match(/-?(?:\d+\.?\d*|\.\d+)/g) ?? []
      if (
        numbers.some(
          (value) => Math.abs(Number(value)) > SVG_LIMITS.maxCoordinate,
        )
      ) {
        return 'svg-transform-range'
      }
    }
    for (const [key, kind] of [
      ['clipPath', 'clip'],
      ['markerStart', 'marker'],
      ['markerEnd', 'marker'],
    ] as const) {
      const value = props[key]
      if (typeof value === 'string') refs.push({ value, kind })
    }
    for (const key of ['fill', 'stroke', 'stopColor'] as const) {
      const value = props[key]
      if (typeof value === 'string' && isInternalSvgRef(value)) {
        refs.push({ value, kind: 'paint' })
      } else if (
        typeof value === 'string' &&
        !isSafeSvgColor(value) &&
        value !== 'none'
      ) {
        return 'svg-unsafe-color'
      }
    }
    const children = node.children ?? []
    const childError = checkChildren(node.type, children)
    if (childError) return childError
    for (const child of children) {
      const error = visit(child, depth + 1)
      if (error) return error
    }
    return null
  }

  for (const node of doc.elements) {
    const error = visit(node, 1)
    if (error) return { ok: false, reason: error }
  }
  if (refs.length > SVG_LIMITS.maxRefs)
    return { ok: false, reason: 'svg-too-many-refs' }

  for (const ref of refs) {
    const id = svgRefId(ref.value) ?? ref.value.slice(1)
    const target = ids.get(id)
    if (!target) return { ok: false, reason: 'svg-missing-ref' }
    if (ref.kind === 'clip' && target !== 'clipPath') {
      return { ok: false, reason: 'svg-invalid-ref' }
    }
    if (ref.kind === 'marker' && target !== 'marker') {
      return { ok: false, reason: 'svg-invalid-ref' }
    }
    if (
      ref.kind === 'paint' &&
      target !== 'linearGradient' &&
      target !== 'radialGradient'
    ) {
      return { ok: false, reason: 'svg-invalid-ref' }
    }
  }

  return { ok: true, ids: new Set(ids.keys()) }
}

export function svgNamespace(partId: string): string {
  const cleaned = partId.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40)
  return cleaned.length > 0 ? cleaned : 'svg'
}

export function namespaceSvgId(namespace: string, id: string): string {
  return `${namespace}-${id}`
}

export function resolveSvgPaint(
  value: string,
  namespace: string,
  ids: ReadonlySet<string>,
): string {
  const refId = svgRefId(value)
  if (refId) {
    return ids.has(refId) ? `url(#${namespaceSvgId(namespace, refId)})` : 'none'
  }
  return isSafeSvgColor(value) ? value : 'none'
}

export function resolveSvgRef(
  value: string,
  namespace: string,
  ids: ReadonlySet<string>,
): string | undefined {
  const id = value.startsWith('#') ? value.slice(1) : null
  if (!id || !ids.has(id)) return undefined
  return `#${namespaceSvgId(namespace, id)}`
}

export function collectSvgIds(doc: SvgDocument): Set<string> {
  const ids = new Set<string>()
  const visit = (nodes: readonly SvgNode[]) => {
    for (const node of nodes) {
      const id = node.id ?? node.props?.id
      if (id) ids.add(id)
      if (node.children) visit(node.children)
    }
  }
  visit(doc.elements)
  return ids
}

export function matchesSvgCondition(
  condition: SvgCondition | undefined,
  state: Record<string, string | number | boolean>,
): boolean {
  if (!condition) return true
  if ('equals' in condition) return state[condition.state] === condition.equals
  return state[condition.state] !== condition.notEquals
}
