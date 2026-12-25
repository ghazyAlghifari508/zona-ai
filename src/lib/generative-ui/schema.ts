import { z } from 'zod'
import {
  analyzeCalcExpression,
  CALC_LIMITS,
  type CalcExpression,
  calcExpressionSchema,
} from './calc'
import { GENERATIVE_UI_CATALOG } from './catalog'
import {
  SVG_NUMERIC_PROPS,
  SVG_STRING_PROPS,
  type SvgNode,
  svgDocumentSchema,
  validateSvgDocument,
} from './svg'

export const GENERATIVE_UI_VERSION = 1

export const GENERATIVE_UI_LIMITS = {
  maxSpecBytes: 32 * 1024,
  maxComponents: 80,
  maxDepth: 8,
  maxChildrenPerNode: 24,
  maxTextLength: 2000,
  maxStateKeys: 24,
  maxStateStringLength: 500,
  maxCopyTextLength: 1000,
  maxSpecsPerMessage: 4,
  maxStateUpdatesPerSecond: 30,
  maxOptions: 10,
  maxChecklistItems: 30,
  maxQuizQuestions: 20,
  maxQuizOptions: 6,
  maxTableColumns: 8,
  maxTableRows: 40,
  maxTableCellLength: 160,
  maxChartCategories: 30,
  maxChartSeries: 4,
  maxChartSlices: 12,
  maxChartScatterPoints: 80,
  maxTabs: 6,
} as const

const componentIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]{0,47}$/, 'Invalid component identifier')

const shortIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,31}$/, 'Invalid item identifier')

const statePathSchema = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/, 'Invalid state key')

const finiteNumberSchema = z
  .number()
  .refine(Number.isFinite, 'Number must be finite')

const stateValueSchema = z.union([
  z.string().max(GENERATIVE_UI_LIMITS.maxStateStringLength),
  finiteNumberSchema,
  z.boolean(),
])

export type GenerativeUiStateValue = z.infer<typeof stateValueSchema>

const textSchema = z.string().max(GENERATIVE_UI_LIMITS.maxTextLength)

const shortTextSchema = z.string().max(60)

const stateBindingSchema = z.object({ state: statePathSchema }).strict()

export type GenerativeUiStateBinding = z.infer<typeof stateBindingSchema>

const derivedBindingSchema = z.object({ derived: statePathSchema }).strict()

export type GenerativeUiDerivedBinding = z.infer<typeof derivedBindingSchema>

const textValueSchema = z.union([
  textSchema,
  stateBindingSchema,
  derivedBindingSchema,
])

export type GenerativeUiTextValue = z.infer<typeof textValueSchema>

const numericValueSchema = z.union([
  finiteNumberSchema,
  stateBindingSchema,
  derivedBindingSchema,
])

export type GenerativeUiNumericValue = z.infer<typeof numericValueSchema>

const conditionSchema = z.union([
  z.object({ state: statePathSchema, equals: stateValueSchema }).strict(),
  z.object({ state: statePathSchema, notEquals: stateValueSchema }).strict(),
])

export type GenerativeUiVisibility = z.infer<typeof conditionSchema>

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

const gapSchema = z.enum(['xs', 'sm', 'md', 'lg'])

export type GenerativeUiGap = z.infer<typeof gapSchema>

const alignSchema = z.enum(['start', 'center', 'end', 'stretch'])
const justifySchema = z.enum([
  'start',
  'center',
  'end',
  'between',
  'space-between',
])
const widthSchema = z.enum([
  'auto',
  'full',
  'half',
  'third',
  'two-thirds',
  'quarter',
  '100%',
])
const paddingSchema = z.enum(['none', 'sm', 'md'])
const backgroundSchema = z.enum([
  'none',
  'surface',
  'paper',
  'muted',
  'success',
  'warning',
  'danger',
  'info',
  'sky',
  'accent-blue',
  'accent-coral',
  'accent-marigold',
  'accent-midnight',
  'ink',
])
const toneSchema = z.enum([
  'default',
  'muted',
  'success',
  'warning',
  'danger',
  'info',
  'accent',
  'inverse',
])
const statusToneSchema = z.enum([
  'neutral',
  'success',
  'warning',
  'danger',
  'info',
])
const progressToneSchema = z.enum([
  'default',
  'success',
  'warning',
  'danger',
  'accent',
])
const chartColorSchema = z.enum([
  'blue',
  'coral',
  'marigold',
  'sky',
  'success',
  'warning',
  'neutral',
])

export type GenerativeUiTone = z.infer<typeof toneSchema>
export type GenerativeUiStatusTone = z.infer<typeof statusToneSchema>
export type GenerativeUiProgressTone = z.infer<typeof progressToneSchema>
export type GenerativeUiChartColor = z.infer<typeof chartColorSchema>

const layoutFields = {
  gap: gapSchema.optional(),
  align: alignSchema.optional(),
  justify: justifySchema.optional(),
  width: widthSchema.optional(),
  padding: paddingSchema.optional(),
  border: z.boolean().optional(),
  background: backgroundSchema.optional(),
}

const layoutPropsSchema = z.object(layoutFields).strict()

export type GenerativeUiLayoutProps = z.infer<typeof layoutPropsSchema>

const gridPropsSchema = z
  .object({
    ...layoutFields,
    columns: z
      .union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)])
      .optional(),
  })
  .strict()

export type GenerativeUiGridProps = z.infer<typeof gridPropsSchema>

const previewViewportSchema = z.union([
  z.enum(['desktop', 'tablet', 'mobile']),
  z
    .object({
      width: finiteNumberSchema.min(240).max(1920),
      height: finiteNumberSchema.min(200).max(4000).optional(),
    })
    .strict(),
])

export type GenerativeUiPreviewViewport = z.infer<typeof previewViewportSchema>

const containerPropsSchema = z
  .object({
    ...layoutFields,
    radius: z.enum(['none', 'sm', 'md', 'lg']).optional(),
    elevation: z.enum(['none', 'subtle']).optional(),
    viewport: previewViewportSchema.optional(),
  })
  .strict()

export type GenerativeUiContainerProps = z.infer<typeof containerPropsSchema>

const emptyPropsSchema = z.object({}).strict()

export type GenerativeUiEmptyProps = z.infer<typeof emptyPropsSchema>

const spacerPropsSchema = z
  .object({ size: z.enum(['xs', 'sm', 'md', 'lg']).optional() })
  .strict()

export type GenerativeUiSpacerProps = z.infer<typeof spacerPropsSchema>

const textAlignSchema = z.enum(['left', 'center', 'right'])

const textPropsSchema = z
  .object({
    text: textValueSchema,
    tone: z.enum(['default', 'muted']).optional(),
    color: toneSchema.optional(),
    emphasis: z.enum(['normal', 'medium', 'semibold']).optional(),
    align: textAlignSchema.optional(),
    size: z.enum(['sm', 'md', 'lg', 'xl', '2xl']).optional(),
    font: z.enum(['sans', 'serif', 'mono']).optional(),
  })
  .strict()

export type GenerativeUiTextProps = z.infer<typeof textPropsSchema>

const headingPropsSchema = z
  .object({
    text: textValueSchema,
    level: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional(),
    align: textAlignSchema.optional(),
  })
  .strict()

export type GenerativeUiHeadingProps = z.infer<typeof headingPropsSchema>

const captionPropsSchema = z
  .object({ text: textValueSchema, align: textAlignSchema.optional() })
  .strict()

export type GenerativeUiCaptionProps = z.infer<typeof captionPropsSchema>

const labelPropsSchema = z.object({ text: textValueSchema }).strict()

export type GenerativeUiLabelProps = z.infer<typeof labelPropsSchema>

const metricPropsSchema = z
  .object({
    label: textValueSchema,
    value: textValueSchema,
    unit: shortTextSchema.optional(),
    caption: textValueSchema.optional(),
    tone: toneSchema.optional(),
  })
  .strict()

export type GenerativeUiMetricProps = z.infer<typeof metricPropsSchema>

const progressPropsSchema = z
  .object({
    label: textValueSchema.optional(),
    value: numericValueSchema,
    max: finiteNumberSchema.optional(),
    unit: shortTextSchema.optional(),
    showValue: z.boolean().optional(),
    tone: progressToneSchema.optional(),
  })
  .strict()

export type GenerativeUiProgressProps = z.infer<typeof progressPropsSchema>

const statusPropsSchema = z
  .object({ label: textValueSchema, tone: statusToneSchema })
  .strict()

export type GenerativeUiStatusProps = z.infer<typeof statusPropsSchema>

const optionSchema = z
  .object({
    value: z
      .string()
      .trim()
      .min(1, 'Invalid option value')
      .max(48, 'Invalid option value')
      .refine((value) => {
        for (let index = 0; index < value.length; index += 1) {
          if (value.charCodeAt(index) < 32) return false
        }
        return true
      }, 'Invalid option value'),
    label: textSchema,
  })
  .strict()

export type GenerativeUiOption = z.infer<typeof optionSchema>

const buttonPropsSchema = z
  .object({
    label: textSchema,
    action: generativeUiActionSchema.optional(),
    variant: z.enum(['primary', 'secondary', 'ghost']).optional(),
    disabled: conditionSchema.optional(),
  })
  .strict()

export type GenerativeUiButtonProps = z.infer<typeof buttonPropsSchema>

const checkboxPropsSchema = z
  .object({
    label: textSchema,
    bind: statePathSchema,
    disabled: conditionSchema.optional(),
  })
  .strict()

export type GenerativeUiCheckboxProps = z.infer<typeof checkboxPropsSchema>

const togglePropsSchema = z
  .object({
    label: textSchema,
    bind: statePathSchema,
    disabled: conditionSchema.optional(),
  })
  .strict()

export type GenerativeUiToggleProps = z.infer<typeof togglePropsSchema>

const inputPropsSchema = z
  .object({
    label: textSchema.optional(),
    bind: statePathSchema,
    placeholder: textSchema.optional(),
    inputType: z.enum(['text', 'number']).optional(),
    required: z.boolean().optional(),
    disabled: conditionSchema.optional(),
  })
  .strict()

export type GenerativeUiInputProps = z.infer<typeof inputPropsSchema>

const numericInputPropsSchema = z
  .object({
    label: textSchema.optional(),
    bind: statePathSchema,
    placeholder: textSchema.optional(),
    min: finiteNumberSchema.optional(),
    max: finiteNumberSchema.optional(),
    step: finiteNumberSchema.optional(),
    unit: shortTextSchema.optional(),
    required: z.boolean().optional(),
    disabled: conditionSchema.optional(),
  })
  .strict()

export type GenerativeUiNumericInputProps = z.infer<
  typeof numericInputPropsSchema
>

const textareaPropsSchema = z
  .object({
    label: textSchema.optional(),
    bind: statePathSchema,
    placeholder: textSchema.optional(),
    rows: z
      .union([
        z.literal(2),
        z.literal(3),
        z.literal(4),
        z.literal(5),
        z.literal(6),
      ])
      .optional(),
    required: z.boolean().optional(),
    disabled: conditionSchema.optional(),
  })
  .strict()

export type GenerativeUiTextareaProps = z.infer<typeof textareaPropsSchema>

const selectPropsSchema = z
  .object({
    label: textSchema.optional(),
    bind: statePathSchema,
    placeholder: textSchema.optional(),
    options: z.array(optionSchema).min(2).max(GENERATIVE_UI_LIMITS.maxOptions),
    disabled: conditionSchema.optional(),
  })
  .strict()

export type GenerativeUiSelectProps = z.infer<typeof selectPropsSchema>

const radioGroupPropsSchema = z
  .object({
    label: textSchema.optional(),
    bind: statePathSchema,
    options: z.array(optionSchema).min(2).max(GENERATIVE_UI_LIMITS.maxOptions),
    disabled: conditionSchema.optional(),
  })
  .strict()

export type GenerativeUiRadioGroupProps = z.infer<typeof radioGroupPropsSchema>

const sliderPropsSchema = z
  .object({
    label: textSchema.optional(),
    bind: statePathSchema,
    min: finiteNumberSchema,
    max: finiteNumberSchema,
    step: finiteNumberSchema.optional(),
    unit: shortTextSchema.optional(),
    showValue: z.boolean().optional(),
    disabled: conditionSchema.optional(),
  })
  .strict()

export type GenerativeUiSliderProps = z.infer<typeof sliderPropsSchema>

const segmentedPropsSchema = z
  .object({
    label: textSchema.optional(),
    bind: statePathSchema,
    options: z.array(optionSchema).min(2).max(GENERATIVE_UI_LIMITS.maxOptions),
    disabled: conditionSchema.optional(),
  })
  .strict()

export type GenerativeUiSegmentedProps = z.infer<typeof segmentedPropsSchema>

const tabsPropsSchema = z
  .object({
    bind: statePathSchema,
    label: textSchema.optional(),
    variant: z.enum(['line', 'pills']).optional(),
  })
  .strict()

export type GenerativeUiTabsProps = z.infer<typeof tabsPropsSchema>

const tabPropsSchema = z
  .object({
    label: textSchema,
    value: z.string().regex(/^[a-zA-Z0-9_-]{1,32}$/, 'Invalid tab value'),
  })
  .strict()

export type GenerativeUiTabProps = z.infer<typeof tabPropsSchema>

const checklistItemSchema = z
  .object({
    id: shortIdSchema,
    label: z.string().min(1).max(300),
    description: z.string().max(500).optional(),
  })
  .strict()

const checklistPropsSchema = z
  .object({
    title: textSchema.optional(),
    items: z
      .array(checklistItemSchema)
      .min(1)
      .max(GENERATIVE_UI_LIMITS.maxChecklistItems),
    showProgress: z.boolean().optional(),
    reset: z.boolean().optional(),
    copy: z.boolean().optional(),
    caption: textSchema.optional(),
  })
  .strict()

export type GenerativeUiChecklistProps = z.infer<typeof checklistPropsSchema>

const quizOptionSchema = z
  .object({
    id: shortIdSchema,
    label: z.string().min(1).max(200),
  })
  .strict()

const quizQuestionSchema = z
  .object({
    id: shortIdSchema,
    prompt: z.string().min(1).max(600),
    type: z.enum(['single', 'multi', 'truefalse']),
    options: z
      .array(quizOptionSchema)
      .min(2)
      .max(GENERATIVE_UI_LIMITS.maxQuizOptions),
    correct: z
      .array(shortIdSchema)
      .min(1)
      .max(GENERATIVE_UI_LIMITS.maxQuizOptions),
    explanation: z.string().max(600).optional(),
  })
  .strict()

const quizPropsSchema = z
  .object({
    title: textSchema.optional(),
    questions: z
      .array(quizQuestionSchema)
      .min(1)
      .max(GENERATIVE_UI_LIMITS.maxQuizQuestions),
    reveal: z.enum(['onSelect', 'onSubmit']).optional(),
    showProgress: z.boolean().optional(),
  })
  .strict()

export type GenerativeUiQuizProps = z.infer<typeof quizPropsSchema>
export type GenerativeUiQuizQuestion = z.infer<typeof quizQuestionSchema>

const chartHeightSchema = z.number().min(120).max(400)

const numberFormatSchema = z.enum(['number', 'compact', 'currency', 'percent'])

export type GenerativeUiNumberFormat = z.infer<typeof numberFormatSchema>

const chartBaseFields = {
  title: textSchema.optional(),
  caption: textSchema.optional(),
  xLabel: shortTextSchema.optional(),
  yLabel: shortTextSchema.optional(),
  unit: shortTextSchema.optional(),
  numberFormat: numberFormatSchema.optional(),
  height: chartHeightSchema.optional(),
}

const chartSeriesSchema = z
  .object({
    name: z.string().min(1).max(40),
    color: chartColorSchema.optional(),
    values: z
      .array(finiteNumberSchema.nullable())
      .min(1)
      .max(GENERATIVE_UI_LIMITS.maxChartCategories),
  })
  .strict()

const chartCartesianPropsSchema = z
  .object({
    ...chartBaseFields,
    kind: z.enum(['bar', 'hbar', 'line', 'area']),
    categories: z
      .array(z.string().min(1).max(40))
      .min(1)
      .max(GENERATIVE_UI_LIMITS.maxChartCategories),
    series: z
      .array(chartSeriesSchema)
      .min(1)
      .max(GENERATIVE_UI_LIMITS.maxChartSeries),
  })
  .strict()

const chartSliceSchema = z
  .object({
    label: z.string().min(1).max(40),
    value: finiteNumberSchema,
    color: chartColorSchema.optional(),
  })
  .strict()

const chartPiePropsSchema = z
  .object({
    ...chartBaseFields,
    kind: z.literal('pie'),
    donut: z.boolean().optional(),
    slices: z
      .array(chartSliceSchema)
      .min(1)
      .max(GENERATIVE_UI_LIMITS.maxChartSlices),
  })
  .strict()

const chartScatterSeriesSchema = z
  .object({
    name: z.string().min(1).max(40),
    color: chartColorSchema.optional(),
    points: z
      .array(
        z.object({ x: finiteNumberSchema, y: finiteNumberSchema }).strict(),
      )
      .min(1)
      .max(40),
  })
  .strict()

const chartScatterPropsSchema = z
  .object({
    ...chartBaseFields,
    kind: z.literal('scatter'),
    series: z
      .array(chartScatterSeriesSchema)
      .min(1)
      .max(GENERATIVE_UI_LIMITS.maxChartSeries),
  })
  .strict()

const chartPropsSchema = z.union([
  chartCartesianPropsSchema,
  chartPiePropsSchema,
  chartScatterPropsSchema,
])

export type GenerativeUiChartProps = z.infer<typeof chartPropsSchema>
export type GenerativeUiChartCartesianProps = z.infer<
  typeof chartCartesianPropsSchema
>
export type GenerativeUiChartPieProps = z.infer<typeof chartPiePropsSchema>
export type GenerativeUiChartScatterProps = z.infer<
  typeof chartScatterPropsSchema
>

const tableColumnSchema = z
  .object({
    label: z.string().min(1).max(60),
    align: z.enum(['left', 'center', 'right']).optional(),
    format: z.enum(['text', 'number', 'currency', 'percent']).optional(),
    currency: z.enum(['IDR', 'USD']).optional(),
    sortable: z.boolean().optional(),
    filterable: z.boolean().optional(),
    summary: z.enum(['sum', 'avg', 'min', 'max', 'count']).optional(),
  })
  .strict()

export type GenerativeUiTableColumn = z.infer<typeof tableColumnSchema>

const tableCellSchema = z.union([
  z.string().max(GENERATIVE_UI_LIMITS.maxTableCellLength),
  finiteNumberSchema,
  z.null(),
])

export type GenerativeUiTableCell = z.infer<typeof tableCellSchema>

const tablePropsSchema = z
  .object({
    title: textSchema.optional(),
    columns: z
      .array(tableColumnSchema)
      .min(1)
      .max(GENERATIVE_UI_LIMITS.maxTableColumns),
    rows: z
      .array(z.array(tableCellSchema).max(GENERATIVE_UI_LIMITS.maxTableColumns))
      .min(1)
      .max(GENERATIVE_UI_LIMITS.maxTableRows),
    selectable: z.boolean().optional(),
    filterable: z.boolean().optional(),
    caption: textSchema.optional(),
  })
  .strict()

export type GenerativeUiTableProps = z.infer<typeof tablePropsSchema>

const svgComponentPropsSchema = svgDocumentSchema
  .extend({
    maxHeight: z
      .union([z.literal(240), z.literal(360), z.literal(520)])
      .optional(),
  })
  .strict()

export type GenerativeUiSvgProps = z.infer<typeof svgComponentPropsSchema>

const plotPropsSchema = z
  .object({
    expression: calcExpressionSchema,
    xMin: finiteNumberSchema,
    xMax: finiteNumberSchema,
    yMin: finiteNumberSchema.optional(),
    yMax: finiteNumberSchema.optional(),
    samples: z.number().int().min(20).max(400).optional(),
    title: textSchema.optional(),
    xLabel: shortTextSchema.optional(),
    yLabel: shortTextSchema.optional(),
    unit: shortTextSchema.optional(),
    caption: textSchema.optional(),
    height: z
      .union([z.literal(160), z.literal(220), z.literal(280), z.literal(340)])
      .optional(),
    annotations: z
      .array(
        z
          .object({
            x: finiteNumberSchema,
            y: finiteNumberSchema,
            label: z.string().min(1).max(60),
          })
          .strict(),
      )
      .max(6)
      .optional(),
  })
  .strict()

export type GenerativeUiPlotProps = z.infer<typeof plotPropsSchema>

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
  'Metric',
  'Progress',
  'Status',
  'Button',
  'Checkbox',
  'Toggle',
  'Input',
  'NumericInput',
  'Textarea',
  'Select',
  'RadioGroup',
  'Slider',
  'SegmentedControl',
  'Tabs',
  'Tab',
  'Svg',
  'Plot',
  'Checklist',
  'Quiz',
  'Chart',
  'Table',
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
  | NodeBase<'Container', GenerativeUiContainerProps>
  | NodeBase<'Divider', GenerativeUiEmptyProps>
  | NodeBase<'Spacer', GenerativeUiSpacerProps>
  | NodeBase<'Text', GenerativeUiTextProps>
  | NodeBase<'Heading', GenerativeUiHeadingProps>
  | NodeBase<'Caption', GenerativeUiCaptionProps>
  | NodeBase<'Label', GenerativeUiLabelProps>
  | NodeWithRequiredProps<'Metric', GenerativeUiMetricProps>
  | NodeWithRequiredProps<'Progress', GenerativeUiProgressProps>
  | NodeWithRequiredProps<'Status', GenerativeUiStatusProps>
  | NodeWithRequiredProps<'Button', GenerativeUiButtonProps>
  | NodeWithRequiredProps<'Checkbox', GenerativeUiCheckboxProps>
  | NodeWithRequiredProps<'Toggle', GenerativeUiToggleProps>
  | NodeWithRequiredProps<'Input', GenerativeUiInputProps>
  | NodeWithRequiredProps<'NumericInput', GenerativeUiNumericInputProps>
  | NodeWithRequiredProps<'Textarea', GenerativeUiTextareaProps>
  | NodeWithRequiredProps<'Select', GenerativeUiSelectProps>
  | NodeWithRequiredProps<'RadioGroup', GenerativeUiRadioGroupProps>
  | NodeWithRequiredProps<'Slider', GenerativeUiSliderProps>
  | NodeWithRequiredProps<'SegmentedControl', GenerativeUiSegmentedProps>
  | NodeWithRequiredProps<'Tabs', GenerativeUiTabsProps>
  | NodeWithRequiredProps<'Tab', GenerativeUiTabProps>
  | NodeWithRequiredProps<'Svg', GenerativeUiSvgProps>
  | NodeWithRequiredProps<'Plot', GenerativeUiPlotProps>
  | NodeWithRequiredProps<'Checklist', GenerativeUiChecklistProps>
  | NodeWithRequiredProps<'Quiz', GenerativeUiQuizProps>
  | NodeWithRequiredProps<'Chart', GenerativeUiChartProps>
  | NodeWithRequiredProps<'Table', GenerativeUiTableProps>

export type GenerativeUiNodeOf<T extends ComponentType> = Extract<
  GenerativeUiNode,
  { type: T }
>

const baseNodeFields = {
  id: componentIdSchema,
  visible: conditionSchema.optional(),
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

function requiredContainerNodeSchema<
  T extends ComponentType,
  P extends z.ZodType,
>(type: T, propsSchema: P) {
  return z
    .object({
      ...baseNodeFields,
      type: z.literal(type),
      props: propsSchema,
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
    containerNodeSchema('Container', containerPropsSchema),
    optionalLeafNodeSchema('Divider', emptyPropsSchema),
    optionalLeafNodeSchema('Spacer', spacerPropsSchema),
    optionalLeafNodeSchema('Text', textPropsSchema),
    optionalLeafNodeSchema('Heading', headingPropsSchema),
    optionalLeafNodeSchema('Caption', captionPropsSchema),
    optionalLeafNodeSchema('Label', labelPropsSchema),
    requiredLeafNodeSchema('Metric', metricPropsSchema),
    requiredLeafNodeSchema('Progress', progressPropsSchema),
    requiredLeafNodeSchema('Status', statusPropsSchema),
    requiredLeafNodeSchema('Button', buttonPropsSchema),
    requiredLeafNodeSchema('Checkbox', checkboxPropsSchema),
    requiredLeafNodeSchema('Toggle', togglePropsSchema),
    requiredLeafNodeSchema('Input', inputPropsSchema),
    requiredLeafNodeSchema('NumericInput', numericInputPropsSchema),
    requiredLeafNodeSchema('Textarea', textareaPropsSchema),
    requiredLeafNodeSchema('Select', selectPropsSchema),
    requiredLeafNodeSchema('RadioGroup', radioGroupPropsSchema),
    requiredLeafNodeSchema('Slider', sliderPropsSchema),
    requiredLeafNodeSchema('SegmentedControl', segmentedPropsSchema),
    requiredContainerNodeSchema('Tabs', tabsPropsSchema),
    requiredContainerNodeSchema('Tab', tabPropsSchema),
    requiredLeafNodeSchema('Svg', svgComponentPropsSchema),
    requiredLeafNodeSchema('Plot', plotPropsSchema),
    requiredLeafNodeSchema('Checklist', checklistPropsSchema),
    requiredLeafNodeSchema('Quiz', quizPropsSchema),
    requiredLeafNodeSchema('Chart', chartPropsSchema),
    requiredLeafNodeSchema('Table', tablePropsSchema),
  ]),
)

const initialStateSchema = z
  .record(statePathSchema, stateValueSchema)
  .refine(
    (state) => Object.keys(state).length <= GENERATIVE_UI_LIMITS.maxStateKeys,
    `State may define at most ${GENERATIVE_UI_LIMITS.maxStateKeys} keys`,
  )

const derivedSchema = z
  .record(statePathSchema, calcExpressionSchema)
  .refine(
    (derived) => Object.keys(derived).length <= CALC_LIMITS.maxDerivedKeys,
    `Derived state may define at most ${CALC_LIMITS.maxDerivedKeys} keys`,
  )

export const generativeUiSpecSchema = z
  .object({
    version: z.literal(GENERATIVE_UI_VERSION),
    id: componentIdSchema,
    initialState: initialStateSchema.optional(),
    derived: derivedSchema.optional(),
    root: generativeUiNodeSchema,
  })
  .strict()

export type GenerativeUiSpec = {
  version: typeof GENERATIVE_UI_VERSION
  id: string
  initialState?: Record<string, GenerativeUiStateValue>
  derived?: Record<string, CalcExpression>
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

export function containsForbiddenSpecKey(value: unknown, depth = 0): boolean {
  if (depth > MAX_SCAN_DEPTH) return true
  if (Array.isArray(value)) {
    return value.some((item) => containsForbiddenSpecKey(item, depth + 1))
  }
  if (!value || typeof value !== 'object') return false
  for (const [key, child] of Object.entries(value)) {
    if (key === '__proto__' || key in FORBIDDEN_KEYS || /^on[A-Z]/.test(key))
      return true
    if (containsForbiddenSpecKey(child, depth + 1)) return true
  }
  return false
}

function validateDerived(
  spec: GenerativeUiSpec,
  initialState: Record<string, GenerativeUiStateValue>,
): string | null {
  const derived = spec.derived ?? {}
  const derivedKeys = new Set(Object.keys(derived))
  const refsByKey = new Map<string, string[]>()
  let totalNodes = 0

  for (const key of derivedKeys) {
    if (Object.hasOwn(initialState, key)) return 'derived-state-conflict'
  }

  for (const [key, expression] of Object.entries(derived)) {
    const analysis = analyzeCalcExpression(expression)
    if (analysis.depth > CALC_LIMITS.maxDepth) return 'expression-too-deep'
    if (analysis.nodes > CALC_LIMITS.maxNodesPerExpression) {
      return 'expression-too-complex'
    }
    totalNodes += analysis.nodes
    if (totalNodes > CALC_LIMITS.maxTotalNodes) return 'expression-too-complex'
    for (const ref of analysis.refs) {
      if (!Object.hasOwn(initialState, ref) && !derivedKeys.has(ref)) {
        return 'unknown-ref'
      }
    }
    refsByKey.set(
      key,
      analysis.refs.filter((ref) => derivedKeys.has(ref)),
    )
  }

  const color = new Map<string, 'visiting' | 'done'>()
  const hasCycle = (key: string): boolean => {
    const current = color.get(key)
    if (current === 'done') return false
    if (current === 'visiting') return true
    color.set(key, 'visiting')
    for (const ref of refsByKey.get(key) ?? []) {
      if (hasCycle(ref)) return true
    }
    color.set(key, 'done')
    return false
  }
  for (const key of derivedKeys) {
    if (hasCycle(key)) return 'circular-reference'
  }
  return null
}

function semanticError(spec: GenerativeUiSpec): string | null {
  const initialState = spec.initialState ?? {}
  const derived = spec.derived ?? {}

  const derivedError = validateDerived(spec, initialState)
  if (derivedError) return derivedError

  const seenIds = new Set<string>()
  let count = 0

  const checkState = (path: string): string | null =>
    Object.hasOwn(initialState, path) ? null : 'unknown-state-key'

  const checkDerived = (path: string): string | null =>
    Object.hasOwn(derived, path) ? null : 'unknown-derived-key'

  const checkCondition = (
    condition: GenerativeUiVisibility | undefined,
  ): string | null => {
    if (!condition) return null
    return checkState(condition.state)
  }

  const checkTextValue = (value: GenerativeUiTextValue | undefined) => {
    if (value === undefined || typeof value === 'string') return null
    if ('state' in value) return checkState(value.state)
    return checkDerived(value.derived)
  }

  const checkOptionValues = (
    options: GenerativeUiOption[],
    bind: string,
    requireMatch: boolean,
  ): string | null => {
    const values = new Set<string>()
    for (const option of options) {
      if (values.has(option.value)) return 'duplicate-option-value'
      values.add(option.value)
    }
    const initial = initialState[bind]
    if (typeof initial !== 'string') return 'state-type-mismatch'
    if (initial.length === 0) {
      return requireMatch ? 'state-option-mismatch' : null
    }
    return values.has(initial) ? null : 'state-option-mismatch'
  }

  const checkSvgBindings = (nodes: SvgNode[]): string | null => {
    for (const svgNode of nodes) {
      if (svgNode.visible) {
        const missing = checkState(svgNode.visible.state)
        if (missing) return missing
      }
      const props = svgNode.props
      if (props) {
        for (const [key, value] of Object.entries(props)) {
          if (value === null || typeof value !== 'object') continue
          if (!('state' in value) && !('derived' in value)) continue
          if ('state' in value) {
            const missing = checkState(value.state)
            if (missing) return missing
            if (SVG_NUMERIC_PROPS.has(key)) {
              if (typeof initialState[value.state] !== 'number') {
                return 'state-type-mismatch'
              }
            } else if (
              SVG_STRING_PROPS.has(key) &&
              (key === 'fill' || key === 'stroke' || key === 'stopColor') &&
              typeof initialState[value.state] !== 'string'
            ) {
              return 'state-type-mismatch'
            }
          } else {
            const missing = checkDerived(value.derived)
            if (missing) return missing
          }
        }
      }
      if (svgNode.children) {
        const childError = checkSvgBindings(svgNode.children)
        if (childError) return childError
      }
    }
    return null
  }

  const visit = (
    node: GenerativeUiNode,
    depth: number,
    parentType: ComponentType | null,
  ): string | null => {
    count += 1
    if (count > GENERATIVE_UI_LIMITS.maxComponents) return 'too-many-components'
    if (depth > GENERATIVE_UI_LIMITS.maxDepth) return 'nesting-too-deep'
    if (seenIds.has(node.id)) return 'duplicate-node-id'
    seenIds.add(node.id)

    const conditionError = checkCondition(node.visible)
    if (conditionError) return conditionError

    switch (node.type) {
      case 'Text':
      case 'Heading':
      case 'Caption':
      case 'Label':
      case 'Metric': {
        if (node.type === 'Metric') {
          const labelError = checkTextValue(node.props.label)
          if (labelError) return labelError
          const valueError = checkTextValue(node.props.value)
          if (valueError) return valueError
          if (node.props.caption) {
            const captionError = checkTextValue(node.props.caption)
            if (captionError) return captionError
          }
          break
        }
        const valueError = checkTextValue(node.props?.text)
        if (valueError) return valueError
        break
      }
      case 'Progress': {
        if (node.props.max !== undefined && node.props.max <= 0) {
          return 'invalid-range'
        }
        if (node.props.label) {
          const labelError = checkTextValue(node.props.label)
          if (labelError) return labelError
        }
        if (typeof node.props.value !== 'number') {
          if ('state' in node.props.value) {
            const missing = checkState(node.props.value.state)
            if (missing) return missing
            if (typeof initialState[node.props.value.state] !== 'number') {
              return 'state-type-mismatch'
            }
          } else if (!Object.hasOwn(derived, node.props.value.derived)) {
            return 'unknown-derived-key'
          }
        }
        break
      }
      case 'Status': {
        const labelError = checkTextValue(node.props.label)
        if (labelError) return labelError
        break
      }
      case 'Button': {
        const action = node.props.action
        const allowed = GENERATIVE_UI_CATALOG.Button.actions
        if (action && !allowed.includes(action.type))
          return 'unsupported-action'
        if (action?.type === 'setState') {
          const missing = checkState(action.path)
          if (missing) return missing
          if (typeof initialState[action.path] !== typeof action.value)
            return 'state-type-mismatch'
        }
        if (action?.type === 'toggleState') {
          const missing = checkState(action.path)
          if (missing) return missing
          if (typeof initialState[action.path] !== 'boolean')
            return 'state-type-mismatch'
        }
        const disabledError = checkCondition(node.props.disabled)
        if (disabledError) return disabledError
        break
      }
      case 'Checkbox':
      case 'Toggle': {
        const missing = checkState(node.props.bind)
        if (missing) return missing
        if (typeof initialState[node.props.bind] !== 'boolean')
          return 'state-type-mismatch'
        const disabledError = checkCondition(node.props.disabled)
        if (disabledError) return disabledError
        break
      }
      case 'Input':
      case 'Textarea': {
        const missing = checkState(node.props.bind)
        if (missing) return missing
        if (typeof initialState[node.props.bind] !== 'string')
          return 'state-type-mismatch'
        const disabledError = checkCondition(node.props.disabled)
        if (disabledError) return disabledError
        break
      }
      case 'NumericInput': {
        const missing = checkState(node.props.bind)
        if (missing) return missing
        if (typeof initialState[node.props.bind] !== 'number')
          return 'state-type-mismatch'
        const { min, max, step } = node.props
        if (min !== undefined && max !== undefined && min > max) {
          return 'invalid-range'
        }
        if (step !== undefined && step <= 0) return 'invalid-range'
        const disabledError = checkCondition(node.props.disabled)
        if (disabledError) return disabledError
        break
      }
      case 'Slider': {
        const missing = checkState(node.props.bind)
        if (missing) return missing
        if (typeof initialState[node.props.bind] !== 'number')
          return 'state-type-mismatch'
        if (node.props.min >= node.props.max) return 'invalid-range'
        if (node.props.step !== undefined && node.props.step <= 0) {
          return 'invalid-range'
        }
        const disabledError = checkCondition(node.props.disabled)
        if (disabledError) return disabledError
        break
      }
      case 'Select':
      case 'RadioGroup': {
        const missing = checkState(node.props.bind)
        if (missing) return missing
        if (typeof initialState[node.props.bind] !== 'string')
          return 'state-type-mismatch'
        const optionError = checkOptionValues(
          node.props.options,
          node.props.bind,
          false,
        )
        if (optionError) return optionError
        const disabledError = checkCondition(node.props.disabled)
        if (disabledError) return disabledError
        break
      }
      case 'SegmentedControl': {
        const missing = checkState(node.props.bind)
        if (missing) return missing
        if (typeof initialState[node.props.bind] !== 'string')
          return 'state-type-mismatch'
        const optionError = checkOptionValues(
          node.props.options,
          node.props.bind,
          true,
        )
        if (optionError) return optionError
        const disabledError = checkCondition(node.props.disabled)
        if (disabledError) return disabledError
        break
      }
      case 'Tabs': {
        const missing = checkState(node.props.bind)
        if (missing) return missing
        if (typeof initialState[node.props.bind] !== 'string')
          return 'state-type-mismatch'
        const tabs = node.children ?? []
        if (tabs.length === 0) return 'tabs-required'
        if (tabs.length > GENERATIVE_UI_LIMITS.maxTabs) return 'too-many-tabs'
        const values = new Set<string>()
        for (const child of tabs) {
          if (child.type !== 'Tab') return 'invalid-child'
          if (values.has(child.props.value)) return 'duplicate-tab-value'
          values.add(child.props.value)
        }
        if (!values.has(String(initialState[node.props.bind]))) {
          return 'state-option-mismatch'
        }
        break
      }
      case 'Tab': {
        if (parentType !== 'Tabs') return 'invalid-child'
        break
      }
      case 'Svg': {
        const doc = {
          viewBox: node.props.viewBox,
          elements: node.props.elements,
          title: node.props.title,
          description: node.props.description,
          background: node.props.background,
        }
        const svgResult = validateSvgDocument(doc)
        if (!svgResult.ok) return svgResult.reason
        const bindingError = checkSvgBindings(node.props.elements)
        if (bindingError) return bindingError
        break
      }
      case 'Plot': {
        const props = node.props
        if (props.xMin >= props.xMax) return 'invalid-range'
        if (
          props.yMin !== undefined &&
          props.yMax !== undefined &&
          props.yMin >= props.yMax
        ) {
          return 'invalid-range'
        }
        const analysis = analyzeCalcExpression(props.expression)
        if (analysis.depth > CALC_LIMITS.maxDepth) return 'expression-too-deep'
        if (analysis.nodes > CALC_LIMITS.maxNodesPerExpression) {
          return 'expression-too-complex'
        }
        for (const refKey of analysis.refs) {
          if (refKey === 'x') continue
          if (Object.hasOwn(initialState, refKey)) continue
          if (Object.hasOwn(derived, refKey)) continue
          return 'unknown-ref'
        }
        break
      }
      case 'Checklist': {
        const ids = new Set<string>()
        for (const item of node.props.items) {
          if (ids.has(item.id)) return 'duplicate-item-id'
          ids.add(item.id)
        }
        break
      }
      case 'Quiz': {
        const questionIds = new Set<string>()
        for (const question of node.props.questions) {
          if (questionIds.has(question.id)) return 'duplicate-question-id'
          questionIds.add(question.id)
          const optionIds = new Set<string>()
          for (const option of question.options) {
            if (optionIds.has(option.id)) return 'duplicate-option-id'
            optionIds.add(option.id)
          }
          const correct = new Set<string>()
          for (const answer of question.correct) {
            if (!optionIds.has(answer)) return 'unknown-correct-answer'
            if (correct.has(answer)) return 'duplicate-correct-answer'
            correct.add(answer)
          }
          if (question.type === 'truefalse') {
            if (question.options.length !== 2) return 'invalid-truefalse'
            if (correct.size !== 1) return 'invalid-correct-count'
          } else if (question.type === 'single') {
            if (correct.size !== 1) return 'invalid-correct-count'
          } else if (correct.size >= question.options.length) {
            return 'invalid-correct-count'
          }
        }
        break
      }
      case 'Chart': {
        const props = node.props
        if (props.kind === 'pie') {
          let total = 0
          const sliceLabels = new Set<string>()
          for (const slice of props.slices) {
            if (slice.value < 0) return 'invalid-chart-value'
            if (sliceLabels.has(slice.label)) return 'duplicate-slice-label'
            sliceLabels.add(slice.label)
            total += slice.value
          }
          if (total <= 0) return 'empty-chart-data'
          break
        }
        const names = new Set<string>()
        for (const series of props.series) {
          if (names.has(series.name)) return 'duplicate-series-name'
          names.add(series.name)
        }
        if (props.kind === 'scatter') {
          const totalPoints = props.series.reduce(
            (sum, series) => sum + series.points.length,
            0,
          )
          if (totalPoints > GENERATIVE_UI_LIMITS.maxChartScatterPoints) {
            return 'too-many-chart-points'
          }
          break
        }
        const categories = new Set(props.categories)
        if (categories.size !== props.categories.length) {
          return 'duplicate-category'
        }
        for (const series of props.series) {
          if (series.values.length !== props.categories.length) {
            return 'chart-length-mismatch'
          }
        }
        const hasValue = props.series.some((series) =>
          series.values.some((value) => value !== null),
        )
        if (!hasValue) return 'empty-chart-data'
        break
      }
      case 'Table': {
        const columnLabels = new Set<string>()
        for (const column of node.props.columns) {
          if (columnLabels.has(column.label)) return 'duplicate-column-label'
          columnLabels.add(column.label)
        }
        for (const row of node.props.rows) {
          if (row.length !== node.props.columns.length) {
            return 'table-row-length-mismatch'
          }
        }
        break
      }
      default:
        break
    }

    for (const child of node.children ?? []) {
      if (node.type !== 'Tabs' && child.type === 'Tab') return 'invalid-child'
      const error = visit(child, depth + 1, node.type)
      if (error) return error
    }
    return null
  }

  return visit(spec.root, 1, null)
}

export function validateGenerativeUiSpec(
  raw: unknown,
): GenerativeUiValidationResult {
  if (containsForbiddenSpecKey(raw)) {
    return { ok: false, reason: 'forbidden-key' }
  }
  const parsed = generativeUiSpecSchema.safeParse(raw)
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
