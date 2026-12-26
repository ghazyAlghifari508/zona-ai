import { z } from 'zod'
import { containsForbiddenSpecKey } from './schema'
import {
  svgDocumentSchema,
  svgElementIdSchema,
  validateSvgDocument,
} from './svg'

export const VISUALIZATION_VERSION = 1

export const VISUALIZATION_LIMITS = {
  maxSpecBytes: 32 * 1024,
  maxSpecsPerMessage: 3,
  maxDiagramNodes: 24,
  maxDiagramEdges: 40,
  maxDiagramFields: 8,
  maxAnimationSteps: 24,
  maxAnimationDurationMs: 8000,
  minAnimationDurationMs: 200,
} as const

const visualIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,47}$/, 'Invalid visualization id')

const shortIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,31}$/, 'Invalid diagram id')

const diagramNodeSchema = z
  .object({
    id: shortIdSchema,
    label: z.string().min(1).max(80),
    detail: z.string().max(120).optional(),
    shape: z
      .enum(['box', 'diamond', 'pill', 'circle', 'cylinder', 'entity'])
      .optional(),
    tone: z
      .enum([
        'neutral',
        'blue',
        'coral',
        'marigold',
        'success',
        'warning',
        'danger',
      ])
      .optional(),
    fields: z
      .array(z.string().min(1).max(80))
      .max(VISUALIZATION_LIMITS.maxDiagramFields)
      .optional(),
  })
  .strict()

const diagramEdgeSchema = z
  .object({
    from: shortIdSchema,
    to: shortIdSchema,
    label: z.string().max(60).optional(),
    lineStyle: z.enum(['solid', 'dashed']).optional(),
    arrow: z.enum(['end', 'both', 'none']).optional(),
    variant: z.enum(['sync', 'async', 'return']).optional(),
  })
  .strict()

const diagramPropsSchema = z
  .object({
    type: z.enum(['flow', 'sequence', 'er']),
    direction: z.enum(['TB', 'LR']).optional(),
    nodes: z
      .array(diagramNodeSchema)
      .min(1)
      .max(VISUALIZATION_LIMITS.maxDiagramNodes),
    edges: z.array(diagramEdgeSchema).max(VISUALIZATION_LIMITS.maxDiagramEdges),
    caption: z.string().max(300).optional(),
  })
  .strict()

export type DiagramProps = z.infer<typeof diagramPropsSchema>
export type DiagramNode = z.infer<typeof diagramNodeSchema>
export type DiagramEdge = z.infer<typeof diagramEdgeSchema>

const animationOverrideSchema = z
  .object({
    opacity: z.number().min(0).max(1).optional(),
    fill: z.string().max(64).optional(),
    stroke: z.string().max(64).optional(),
    strokeWidth: z.number().min(0).max(100).optional(),
    x: z.number().min(-100000).max(100000).optional(),
    y: z.number().min(-100000).max(100000).optional(),
    scale: z.number().min(0.1).max(10).optional(),
    content: z.string().max(500).optional(),
  })
  .strict()

const animationStepSchema = z
  .object({
    id: shortIdSchema,
    label: z.string().max(80).optional(),
    active: z.array(svgElementIdSchema).max(200).optional(),
    overrides: z.record(svgElementIdSchema, animationOverrideSchema).optional(),
  })
  .strict()

const animationPropsSchema = z
  .object({
    svg: svgDocumentSchema,
    steps: z
      .array(animationStepSchema)
      .min(1)
      .max(VISUALIZATION_LIMITS.maxAnimationSteps),
    durationMs: z
      .number()
      .min(VISUALIZATION_LIMITS.minAnimationDurationMs)
      .max(VISUALIZATION_LIMITS.maxAnimationDurationMs)
      .optional(),
    autoPlay: z.boolean().optional(),
    loop: z.boolean().optional(),
    caption: z.string().max(300).optional(),
  })
  .strict()

export type AnimationProps = z.infer<typeof animationPropsSchema>
export type AnimationStep = z.infer<typeof animationStepSchema>
export type AnimationOverride = z.infer<typeof animationOverrideSchema>

const svgVisualSchema = z
  .object({
    version: z.literal(VISUALIZATION_VERSION),
    id: visualIdSchema,
    kind: z.literal('svg'),
    title: z.string().max(120).optional(),
    description: z.string().max(300).optional(),
    svg: svgDocumentSchema,
  })
  .strict()

const diagramVisualSchema = z
  .object({
    version: z.literal(VISUALIZATION_VERSION),
    id: visualIdSchema,
    kind: z.literal('diagram'),
    title: z.string().max(120).optional(),
    description: z.string().max(300).optional(),
    diagram: diagramPropsSchema,
  })
  .strict()

const animationVisualSchema = z
  .object({
    version: z.literal(VISUALIZATION_VERSION),
    id: visualIdSchema,
    kind: z.literal('animation'),
    title: z.string().max(120).optional(),
    description: z.string().max(300).optional(),
    animation: animationPropsSchema,
  })
  .strict()

export const visualizationSpecSchema = z.discriminatedUnion('kind', [
  svgVisualSchema,
  diagramVisualSchema,
  animationVisualSchema,
])

export type VisualizationSpec = z.infer<typeof visualizationSpecSchema>
export type SvgVisualizationSpec = z.infer<typeof svgVisualSchema>
export type DiagramVisualizationSpec = z.infer<typeof diagramVisualSchema>
export type AnimationVisualizationSpec = z.infer<typeof animationVisualSchema>

export type VisualizationValidationResult =
  | { ok: true; spec: VisualizationSpec }
  | { ok: false; reason: string }

function validateDiagram(diagram: DiagramProps): string | null {
  const ids = new Set<string>()
  for (const node of diagram.nodes) {
    if (ids.has(node.id)) return 'duplicate-diagram-node'
    ids.add(node.id)
  }
  for (const edge of diagram.edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) {
      return 'unknown-diagram-edge'
    }
    if (diagram.type === 'sequence' && edge.variant === undefined) {
      return 'sequence-edge-variant-required'
    }
  }
  if (diagram.type === 'er') {
    for (const node of diagram.nodes) {
      if (node.fields === undefined) return 'entity-fields-required'
      if (new Set(node.fields).size !== node.fields.length) {
        return 'duplicate-entity-field'
      }
    }
  }
  if (diagram.type === 'sequence' && diagram.edges.length === 0) {
    return 'sequence-messages-required'
  }
  return null
}

function validateAnimation(
  animation: AnimationProps,
  ids: ReadonlySet<string>,
): string | null {
  const stepIds = new Set<string>()
  for (const step of animation.steps) {
    if (stepIds.has(step.id)) return 'duplicate-animation-step'
    stepIds.add(step.id)
    for (const id of step.active ?? []) {
      if (!ids.has(id)) return 'unknown-animation-target'
    }
    for (const id of Object.keys(step.overrides ?? {})) {
      if (!ids.has(id)) return 'unknown-animation-target'
    }
  }
  return null
}

export function validateVisualizationSpec(
  raw: unknown,
): VisualizationValidationResult {
  if (containsForbiddenSpecKey(raw)) {
    return { ok: false, reason: 'forbidden-key' }
  }
  const parsed = visualizationSpecSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, reason: 'schema' }
  const spec = parsed.data

  if (spec.kind === 'svg') {
    const svg = validateSvgDocument(spec.svg)
    return svg.ok ? { ok: true, spec } : { ok: false, reason: svg.reason }
  }
  if (spec.kind === 'diagram') {
    const error = validateDiagram(spec.diagram)
    return error ? { ok: false, reason: error } : { ok: true, spec }
  }
  const svg = validateSvgDocument(spec.animation.svg)
  if (!svg.ok) return { ok: false, reason: svg.reason }
  const error = validateAnimation(spec.animation, svg.ids)
  return error ? { ok: false, reason: error } : { ok: true, spec }
}

export function isVisualizationSpec(raw: unknown): raw is VisualizationSpec {
  return validateVisualizationSpec(raw).ok
}
