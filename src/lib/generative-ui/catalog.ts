import type { ComponentType, GenerativeUiAction } from './schema'

export type GenerativeUiStateBinding =
  | 'text'
  | 'derived'
  | 'checked'
  | 'value'
  | 'number'
  | 'selection'
  | 'active'

export type GenerativeUiCatalogEntry = {
  type: ComponentType
  description: string
  usage: string
  allowedChildren: boolean
  actions: readonly GenerativeUiAction['type'][]
  stateBindings: readonly GenerativeUiStateBinding[]
}

export const GENERATIVE_UI_CATALOG: Record<
  ComponentType,
  GenerativeUiCatalogEntry
> = {
  Stack: {
    type: 'Stack',
    description: 'Vertical group.',
    usage:
      'Stack(gap?: xs|sm|md|lg, align?, justify?, width?, padding?, border?, background?)',
    allowedChildren: true,
    actions: [],
    stateBindings: [],
  },
  Row: {
    type: 'Row',
    description: 'Horizontal wrapping group.',
    usage:
      'Row(gap?: xs|sm|md|lg, align?, justify?, width?, padding?, border?, background?)',
    allowedChildren: true,
    actions: [],
    stateBindings: [],
  },
  Grid: {
    type: 'Grid',
    description: 'Responsive equal-width grid.',
    usage:
      'Grid(columns?: 1|2|3|4, gap?: xs|sm|md|lg, align?, width?, padding?, border?, background?)',
    allowedChildren: true,
    actions: [],
    stateBindings: [],
  },
  Container: {
    type: 'Container',
    description:
      'Bordered surface for one composed unit or a UI preview. Defaults: border true, background surface, padding md. Use sparingly.',
    usage:
      'Container(gap?, align?, justify?, width?, padding?: none|sm|md, border?: boolean, background?: surface|paper|muted|success|warning|danger|info|accent-blue|accent-coral|accent-marigold|accent-midnight|ink, radius?: none|sm|md|lg, elevation?: none|subtle, viewport?: desktop|tablet|mobile|{width,height})',
    allowedChildren: true,
    actions: [],
    stateBindings: [],
  },
  Divider: {
    type: 'Divider',
    description: 'Hairline separator.',
    usage: 'Divider()',
    allowedChildren: false,
    actions: [],
    stateBindings: [],
  },
  Spacer: {
    type: 'Spacer',
    description: 'Vertical space.',
    usage: 'Spacer(size?: xs|sm|md|lg)',
    allowedChildren: false,
    actions: [],
    stateBindings: [],
  },
  Text: {
    type: 'Text',
    description: 'Body text. text may be literal, {state}, or {derived}.',
    usage:
      'Text(text | {state} | {derived}, tone?: default|muted, color?: default|muted|success|warning|danger|info|accent|inverse, emphasis?: normal|medium|semibold, align?: left|center|right, size?: sm|md|lg|xl|2xl, font?: sans|serif|mono)',
    allowedChildren: false,
    actions: [],
    stateBindings: ['text', 'derived'],
  },
  Heading: {
    type: 'Heading',
    description: 'Section heading inside a component.',
    usage: 'Heading(text | {state} | {derived}, level?: 2|3|4, align?)',
    allowedChildren: false,
    actions: [],
    stateBindings: ['text', 'derived'],
  },
  Caption: {
    type: 'Caption',
    description: 'Small muted helper or illustrative-data note.',
    usage: 'Caption(text | {state} | {derived}, align?)',
    allowedChildren: false,
    actions: [],
    stateBindings: ['text', 'derived'],
  },
  Label: {
    type: 'Label',
    description: 'Short label above or beside a control.',
    usage: 'Label(text | {state} | {derived})',
    allowedChildren: false,
    actions: [],
    stateBindings: ['text', 'derived'],
  },
  Metric: {
    type: 'Metric',
    description: 'Label, prominent value, optional unit and caption.',
    usage: 'Metric(label, value | {state} | {derived}, unit?, caption?, tone?)',
    allowedChildren: false,
    actions: [],
    stateBindings: ['text', 'derived'],
  },
  Progress: {
    type: 'Progress',
    description: 'Linear progress bar with optional label and value.',
    usage:
      'Progress(value: number | {state} | {derived}, max?: number>0, label?, unit?, showValue?, tone?: default|success|warning|danger|accent)',
    allowedChildren: false,
    actions: [],
    stateBindings: ['number', 'derived'],
  },
  Status: {
    type: 'Status',
    description: 'Contextual status indicator with tone.',
    usage: 'Status(label | {state}, tone: neutral|success|warning|danger|info)',
    allowedChildren: false,
    actions: [],
    stateBindings: ['text'],
  },
  Button: {
    type: 'Button',
    description: 'Triggers one allowlisted local action.',
    usage:
      'Button(label, action?, variant?: primary|secondary|ghost, disabled?: {state,equals|notEquals}). action is required for functional controls; omit only for a static UI mockup button.',
    allowedChildren: false,
    actions: ['setState', 'toggleState', 'resetState', 'copyText'],
    stateBindings: [],
  },
  Checkbox: {
    type: 'Checkbox',
    description: 'Boolean checkbox bound to a boolean state key.',
    usage: 'Checkbox(label, bind: boolean key, disabled?)',
    allowedChildren: false,
    actions: ['toggleState'],
    stateBindings: ['checked'],
  },
  Toggle: {
    type: 'Toggle',
    description: 'Switch-style boolean control bound to a boolean state key.',
    usage: 'Toggle(label, bind: boolean key, disabled?)',
    allowedChildren: false,
    actions: ['toggleState'],
    stateBindings: ['checked'],
  },
  Input: {
    type: 'Input',
    description: 'Text input bound to a string state key.',
    usage:
      'Input(bind: string key, label?, placeholder?, inputType?: text|number, required?, disabled?)',
    allowedChildren: false,
    actions: ['setState'],
    stateBindings: ['value'],
  },
  NumericInput: {
    type: 'NumericInput',
    description:
      'Numeric input bound to a number state key. Invalid or empty text keeps the last valid number.',
    usage:
      'NumericInput(bind: number key, label?, placeholder?, min?, max?, step?, unit?, required?, disabled?)',
    allowedChildren: false,
    actions: ['setState'],
    stateBindings: ['number'],
  },
  Textarea: {
    type: 'Textarea',
    description: 'Multi-line text bound to a string state key.',
    usage:
      'Textarea(bind: string key, label?, placeholder?, rows?: 2|3|4|5|6, required?, disabled?)',
    allowedChildren: false,
    actions: ['setState'],
    stateBindings: ['value'],
  },
  Select: {
    type: 'Select',
    description: 'Dropdown bound to a string state key.',
    usage:
      'Select(bind: string key, options: [{value,label}], label?, placeholder?, disabled?)',
    allowedChildren: false,
    actions: ['setState'],
    stateBindings: ['selection'],
  },
  RadioGroup: {
    type: 'RadioGroup',
    description: 'Radio group bound to a string state key.',
    usage:
      'RadioGroup(bind: string key, options: [{value,label}], label?, disabled?)',
    allowedChildren: false,
    actions: ['setState'],
    stateBindings: ['selection'],
  },
  Slider: {
    type: 'Slider',
    description: 'Range slider bound to a number state key.',
    usage:
      'Slider(bind: number key, min, max, step?, label?, unit?, showValue?, disabled?)',
    allowedChildren: false,
    actions: ['setState'],
    stateBindings: ['number'],
  },
  SegmentedControl: {
    type: 'SegmentedControl',
    description:
      'Segmented options bound to a string state key. initialState must equal one option value.',
    usage:
      'SegmentedControl(bind: string key, options: [{value,label}], label?, disabled?)',
    allowedChildren: false,
    actions: ['setState'],
    stateBindings: ['selection'],
  },
  Tabs: {
    type: 'Tabs',
    description:
      'Tab container bound to a string state key holding the active Tab value. Children must be Tab nodes.',
    usage:
      'Tabs(bind: string key, label?, variant?: line|pills) with Tab children',
    allowedChildren: true,
    actions: ['setState'],
    stateBindings: ['active'],
  },
  Tab: {
    type: 'Tab',
    description:
      'One tab panel inside Tabs. Only valid as a direct child of Tabs.',
    usage: 'Tab(label, value, children)',
    allowedChildren: true,
    actions: [],
    stateBindings: [],
  },
  Svg: {
    type: 'Svg',
    description:
      'Interactive declarative SVG illustration. Geometry, colors, and text can bind to state or derived values; controls in the same spec update it.',
    usage:
      'Svg(viewBox: [w,h], elements: SvgNode[], title?, description?, maxHeight?: 240|360|520). Elements: g, rect, circle, ellipse, line, polyline, polygon, path, text, tspan, defs, clipPath, marker, linearGradient, radialGradient, stop. Props use literal, {state}, or {derived} for numbers/text; fill/stroke accept hex/currentColor/url(#localId).',
    allowedChildren: false,
    actions: [],
    stateBindings: ['text', 'derived', 'number'],
  },
  Plot: {
    type: 'Plot',
    description:
      'Function plot sampled from a restricted expression. Refs can be state/derived coefficients; x is the free variable.',
    usage:
      'Plot(expression: calcExpr, xMin, xMax, yMin?, yMax?, samples?: 40|80|120|200|400, title?, xLabel?, yLabel?, unit?, caption?, height?, annotations?: [{x,y,label}])',
    allowedChildren: false,
    actions: [],
    stateBindings: ['derived'],
  },
  Checklist: {
    type: 'Checklist',
    description:
      'Interactive checklist with independent completion, progress, reset, and copy. Local state only.',
    usage:
      'Checklist(items: [{id,label,description?}], title?, showProgress?, reset?, copy?, caption?)',
    allowedChildren: false,
    actions: [],
    stateBindings: [],
  },
  Quiz: {
    type: 'Quiz',
    description:
      'Interactive quiz with single, multi, and true/false questions, feedback, explanations, score, and restart. Answers stay hidden until checked.',
    usage:
      'Quiz(questions: [{id,prompt,type: single|multi|truefalse,options:[{id,label}],correct:[optionId],explanation?}], title?, reveal?: onSelect|onSubmit, showProgress?)',
    allowedChildren: false,
    actions: [],
    stateBindings: [],
  },
  Chart: {
    type: 'Chart',
    description:
      'SVG chart with legend, axis labels, and value tooltips. Use caption to mark illustrative data.',
    usage:
      'Chart(kind: bar|hbar|line|area with categories:[label] and series:[{name,values:[number|null]}]) or Chart(kind: pie, slices:[{label,value}], donut?) or Chart(kind: scatter, series:[{name,points:[{x,y}]}]). Optional title, caption, xLabel, yLabel, unit, numberFormat?: number|compact|currency|percent, height?: 160|200|240|280.',
    allowedChildren: false,
    actions: [],
    stateBindings: [],
  },
  Table: {
    type: 'Table',
    description:
      'Structured data table with sorting, filtering, optional row selection, summary, and copy. Rows are arrays aligned to columns.',
    usage:
      'Table(columns: [{label,align?,format?: text|number|currency|percent,currency?: IDR|USD,sortable?,filterable?,summary?: sum|avg|min|max|count}], rows: cell[][], title?, caption?, selectable?, filterable?)',
    allowedChildren: false,
    actions: [],
    stateBindings: [],
  },
}
