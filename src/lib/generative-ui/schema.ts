import { z } from 'zod'
import { GENERATIVE_UI_CATALOG } from './catalog'

export const GENERATIVE_UI_VERSION = 1

export const GENERATIVE_UI_LIMITS = {
  maxSpecBytes: 16 * 1024,
  maxComponents: 40,
  maxDepth: 8,
  maxChildrenPerNode: 24,
  maxTextLength: 2000,
  maxStateKeys: 24,
  maxStateStringLength: 500,
  maxCopyTextLength: 1000,
  maxSpecsPerMessage: 4,
  maxStateUpdatesPerSecond: 30,
} as const

const componentIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,47}$/, 'Invalid component identifier')

const statePathSchema = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_]{0,31}$/, 'Invalid state key')

const stateValueSchema = z.union([
  z.string().max(GENERATIVE_UI_LIMITS.maxStateStringLength),
  z.number().refine(Number.isFinite, 'Number must be finite'),
  z.boolean(),
])

export type GenerativeUiStateValue = z.infer<typeof stateValueSchema>

const textSchema = z.string().max(GENERATIVE_UI_LIMITS.maxTextLength)

const stateBindingSchema = z.object({ state: statePathSchema }).strict()

export type GenerativeUiStateBinding = z.infer<typeof stateBindingSchema>

const textValueSchema = z.union([textSchema, stateBindingSchema])

export type GenerativeUiTextValue = z.infer<typeof textValueSchema>

const visibilitySchema = z.union([
  z.object({ state: statePathSchema, equals: stateValueSchema }).strict(),
  z.object({ state: statePathSchema, notEquals: stateValueSchema }).strict(),
])

export type GenerativeUiVisibility = z.infer<typeof visibilitySchema>

export const generativeUiActionSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('setState'),
      path: statePathSchema,
      value: stateValueSchema,
    })
    .strict(),
  z.object({ type: z.literal('toggleState'), path: statePathSchema }).strict(),
  z.object({ type: z.literal('resetState') }).strict(),
  z
    .object({
      type: z.literal('copyText'),
      text: z.string().min(1).max(GENERATIVE_UI_LIMITS.maxCopyTextLength),
    })
    .strict(),
])

export type GenerativeUiAction = z.infer<typeof generativeUiActionSchema>

const gapSchema = z.enum(['sm', 'md', 'lg'])

export type GenerativeUiGap = z.infer<typeof gapSchema>

const layoutPropsSchema = z.object({ gap: gapSchema.optional() }).strict()

export type GenerativeUiLayoutProps = z.infer<typeof layoutPropsSchema>

const gridPropsSchema = z
  .object({
    gap: gapSchema.optional(),
    columns: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  })
  .strict()

export type GenerativeUiGridProps = z.infer<typeof gridPropsSchema>

const emptyPropsSchema = z.object({}).strict()

export type GenerativeUiEmptyProps = z.infer<typeof emptyPropsSchema>

const spacerPropsSchema = z
  .object({ size: z.enum(['sm', 'md', 'lg']).optional() })
  .strict()

export type GenerativeUiSpacerProps = z.infer<typeof spacerPropsSchema>

const textPropsSchema = z
  .object({
    text: textValueSchema,
    tone: z.enum(['default', 'muted']).optional(),
  })
  .strict()

export type GenerativeUiTextProps = z.infer<typeof textPropsSchema>

const headingPropsSchema = z
  .object({
    text: textValueSchema,
    level: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional(),
  })
  .strict()

export type GenerativeUiHeadingProps = z.infer<typeof headingPropsSchema>

const captionPropsSchema = z.object({ text: textValueSchema }).strict()

export type GenerativeUiCaptionProps = z.infer<typeof captionPropsSchema>

const labelPropsSchema = z.object({ text: textValueSchema }).strict()

export type GenerativeUiLabelProps = z.infer<typeof labelPropsSchema>

const buttonPropsSchema = z
  .object({
    label: textSchema,
    action: generativeUiActionSchema,
    variant: z.enum(['primary', 'secondary', 'ghost']).optional(),
  })
  .strict()

export type GenerativeUiButtonProps = z.infer<typeof buttonPropsSchema>

const checkboxPropsSchema = z
  .object({ label: textSchema, bind: statePathSchema })
  .strict()

export type GenerativeUiCheckboxProps = z.infer<typeof checkboxPropsSchema>

const inputPropsSchema = z
  .object({
    label: textSchema.optional(),
    bind: statePathSchema,
    placeholder: textSchema.optional(),
    inputType: z.enum(['text', 'number']).optional(),
  })
  .strict()

export type GenerativeUiInputProps = z.infer<typeof inputPropsSchema>

export const GENERATIVE_UI_COMPONENT_TYPES = [
  'Stack',
  'Row',
  'Grid',
  'Container',
  'Divider',
  'Spacer',
  'Text',
  'Heading',
  'Caption',
  'Label',
  'Button',
  'Checkbox',
  'Input',
] as const

export type ComponentType = (typeof GENERATIVE_UI_COMPONENT_TYPES)[number]

type NodeBase<T extends ComponentType, P> = {
  id: string
  type: T
  props?: P
  children?: GenerativeUiNode[]
  visible?: GenerativeUiVisibility
}

type NodeWithRequiredProps<T extends ComponentType, P> = Omit<
  NodeBase<T, P>,
  'props'
> & {
  props: P
}

export type GenerativeUiNode =
  | NodeBase<'Stack', GenerativeUiLayoutProps>
  | NodeBase<'Row', GenerativeUiLayoutProps>
  | NodeBase<'Grid', GenerativeUiGridProps>
  | NodeBase<'Container', GenerativeUiLayoutProps>
  | NodeBase<'Divider', GenerativeUiEmptyProps>
  | NodeBase<'Spacer', GenerativeUiSpacerProps>
  | NodeBase<'Text', GenerativeUiTextProps>
  | NodeBase<'Heading', GenerativeUiHeadingProps>
  | NodeBase<'Caption', GenerativeUiCaptionProps>
  | NodeBase<'Label', GenerativeUiLabelProps>
  | NodeWithRequiredProps<'Button', GenerativeUiButtonProps>
  | NodeWithRequiredProps<'Checkbox', GenerativeUiCheckboxProps>
  | NodeWithRequiredProps<'Input', GenerativeUiInputProps>

export type GenerativeUiNodeOf<T extends ComponentType> = Extract<
  GenerativeUiNode,
  { type: T }
>

const baseNodeFields = {
  id: componentIdSchema,
  visible: visibilitySchema.optional(),
}

function containerNodeSchema<T extends ComponentType, P extends z.ZodType>(
  type: T,
  propsSchema: P,
) {
  return z
    .object({
      ...baseNodeFields,
      type: z.literal(type),
      props: propsSchema.optional(),
      children: z
        .array(generativeUiNodeSchema)
        .max(GENERATIVE_UI_LIMITS.maxChildrenPerNode)
        .optional(),
    })
    .strict()
}

function optionalLeafNodeSchema<T extends ComponentType, P extends z.ZodType>(
  type: T,
  propsSchema: P,
) {
  return z
    .object({
      ...baseNodeFields,
      type: z.literal(type),
      props: propsSchema.optional(),
    })
    .strict()
}

function requiredLeafNodeSchema<T extends ComponentType, P extends z.ZodType>(
  type: T,
  propsSchema: P,
) {
  return z
    .object({
      ...baseNodeFields,
      type: z.literal(type),
      props: propsSchema,
    })
    .strict()
}

export const generativeUiNodeSchema: z.ZodType<GenerativeUiNode> = z.lazy(() =>
  z.discriminatedUnion('type', [
    containerNodeSchema('Stack', layoutPropsSchema),
    containerNodeSchema('Row', layoutPropsSchema),
    containerNodeSchema('Grid', gridPropsSchema),
    containerNodeSchema('Container', layoutPropsSchema),
    optionalLeafNodeSchema('Divider', emptyPropsSchema),
    optionalLeafNodeSchema('Spacer', spacerPropsSchema),
    optionalLeafNodeSchema('Text', textPropsSchema),
    optionalLeafNodeSchema('Heading', headingPropsSchema),
    optionalLeafNodeSchema('Caption', captionPropsSchema),
    optionalLeafNodeSchema('Label', labelPropsSchema),
    requiredLeafNodeSchema('Button', buttonPropsSchema),
    requiredLeafNodeSchema('Checkbox', checkboxPropsSchema),
    requiredLeafNodeSchema('Input', inputPropsSchema),
  ]),
)

const initialStateSchema = z
  .record(statePathSchema, stateValueSchema)
  .refine(
    (state) => Object.keys(state).length <= GENERATIVE_UI_LIMITS.maxStateKeys,
    `State may define at most ${GENERATIVE_UI_LIMITS.maxStateKeys} keys`,
  )

const specObjectSchema = z
  .object({
    version: z.literal(GENERATIVE_UI_VERSION),
    id: componentIdSchema,
    initialState: initialStateSchema.optional(),
    root: generativeUiNodeSchema,
  })
  .strict()

export type GenerativeUiSpec = {
  version: typeof GENERATIVE_UI_VERSION
  id: string
  initialState?: Record<string, GenerativeUiStateValue>
  root: GenerativeUiNode
}

export type GenerativeUiValidationResult =
  | { ok: true; spec: GenerativeUiSpec }
  | { ok: false; reason: string }

const FORBIDDEN_KEYS = {
  constructor: true,
  prototype: true,
  dangerouslySetInnerHTML: true,
  __html: true,
  className: true,
  style: true,
  href: true,
  src: true,
} as const

const MAX_SCAN_DEPTH = 32

function containsForbiddenKey(value: unknown, depth = 0): boolean {
  if (depth > MAX_SCAN_DEPTH) return true
  if (Array.isArray(value)) {
    return value.some((item) => containsForbiddenKey(item, depth + 1))
  }
  if (!value || typeof value !== 'object') return false
  for (const [key, child] of Object.entries(value)) {
    if (key === '__proto__' || key in FORBIDDEN_KEYS || /^on[A-Z]/.test(key))
      return true
    if (containsForbiddenKey(child, depth + 1)) return true
  }
  return false
}

function semanticError(spec: GenerativeUiSpec): string | null {
  const initialState = spec.initialState ?? {}
  const seenIds = new Set<string>()
  let count = 0

  const checkStateReference = (path: string): string | null =>
    path in initialState ? null : 'unknown-state-key'

  const visit = (node: GenerativeUiNode, depth: number): string | null => {
    count += 1
    if (count > GENERATIVE_UI_LIMITS.maxComponents) return 'too-many-components'
    if (depth > GENERATIVE_UI_LIMITS.maxDepth) return 'nesting-too-deep'
    if (seenIds.has(node.id)) return 'duplicate-node-id'
    seenIds.add(node.id)

    if (node.visible) {
      const missing = checkStateReference(node.visible.state)
      if (missing) return missing
    }

    switch (node.type) {
      case 'Text':
      case 'Heading':
      case 'Caption':
      case 'Label': {
        const value = node.props?.text
        if (value && typeof value === 'object') {
          const missing = checkStateReference(value.state)
          if (missing) return missing
        }
        break
      }
      case 'Button': {
        const action = node.props.action
        const allowed = GENERATIVE_UI_CATALOG.Button.actions
        if (!allowed.includes(action.type)) return 'unsupported-action'
        if (action.type === 'setState') {
          const missing = checkStateReference(action.path)
          if (missing) return missing
          if (typeof initialState[action.path] !== typeof action.value)
            return 'state-type-mismatch'
        }
        if (action.type === 'toggleState') {
          const missing = checkStateReference(action.path)
          if (missing) return missing
          if (typeof initialState[action.path] !== 'boolean')
            return 'state-type-mismatch'
        }
        break
      }
      case 'Checkbox': {
        const missing = checkStateReference(node.props.bind)
        if (missing) return missing
        if (typeof initialState[node.props.bind] !== 'boolean')
          return 'state-type-mismatch'
        break
      }
      case 'Input': {
        const missing = checkStateReference(node.props.bind)
        if (missing) return missing
        if (typeof initialState[node.props.bind] !== 'string')
          return 'state-type-mismatch'
        break
      }
      default:
        break
    }

    for (const child of node.children ?? []) {
      const error = visit(child, depth + 1)
      if (error) return error
    }
    return null
  }

  return visit(spec.root, 1)
}

export function validateGenerativeUiSpec(
  raw: unknown,
): GenerativeUiValidationResult {
  if (containsForbiddenKey(raw)) {
    return { ok: false, reason: 'forbidden-key' }
  }
  const parsed = specObjectSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, reason: 'schema' }
  }
  const spec: GenerativeUiSpec = parsed.data
  const error = semanticError(spec)
  if (error) return { ok: false, reason: error }
  return { ok: true, spec }
}

export function isGenerativeUiSpec(raw: unknown): raw is GenerativeUiSpec {
  return validateGenerativeUiSpec(raw).ok
}
