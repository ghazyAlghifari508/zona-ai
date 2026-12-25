import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { Button } from '@/components/ui/button'
import type { DerivedEvaluation } from '@/lib/generative-ui/calc'
import type {
  ComponentType,
  GenerativeUiAction,
  GenerativeUiGap,
  GenerativeUiLayoutProps,
  GenerativeUiNodeOf,
  GenerativeUiNumericValue,
  GenerativeUiProgressTone,
  GenerativeUiStatusTone,
  GenerativeUiTextProps,
  GenerativeUiTone,
} from '@/lib/generative-ui/schema'
import {
  type GenerativeUiState,
  isGenerativeUiNodeVisible,
  matchesGenerativeUiCondition,
  resolveGenerativeUiText,
} from '@/lib/generative-ui/state'
import { cn } from '@/lib/utils'
import { ChartView } from './ChartView'
import { ChecklistBlock } from './ChecklistBlock'
import { DataTableView } from './DataTableView'
import { PlotView } from './PlotView'
import { usePresentation } from './presentation-context'
import { QuizView } from './QuizView'
import { SvgCanvas } from './SvgCanvas'
import { VirtualViewport } from './VirtualViewport'

export type GenerativeUiRenderContext = {
  state: GenerativeUiState
  derived: DerivedEvaluation
  namespace: string
  dispatch: (action: GenerativeUiAction) => void
}

export type PrimitiveProps<T extends ComponentType> = {
  node: GenerativeUiNodeOf<T>
  ctx: GenerativeUiRenderContext
  children?: ReactNode
}

const GAP_CLASS: Record<GenerativeUiGap, string> = {
  xs: 'gap-1',
  sm: 'gap-1.5',
  md: 'gap-3',
  lg: 'gap-5',
}

const ALIGN_CLASS = {
  start: 'items-start',
  center: 'items-center',
  end: 'items-end',
  stretch: 'items-stretch',
} as const

const JUSTIFY_CLASS = {
  start: 'justify-start',
  center: 'justify-center',
  end: 'justify-end',
  between: 'justify-between',
  'space-between': 'justify-between',
} as const

const WIDTH_CLASS = {
  auto: '',
  full: 'w-full',
  half: 'w-full @sm:w-[calc(50%-0.375rem)]',
  third: 'w-full @sm:w-[calc(33.333%-0.5rem)]',
  'two-thirds': 'w-full @sm:w-[calc(66.666%-0.5rem)]',
  quarter: 'w-full @sm:w-[calc(25%-0.5625rem)]',
  '100%': 'w-full',
} as const

const PADDING_CLASS = {
  none: '',
  sm: 'p-2',
  md: 'p-3',
} as const

const BACKGROUND_CLASS = {
  none: '',
  surface: 'bg-pure-white',
  paper: 'bg-paper',
  muted: 'bg-sky-tint',
  success: 'bg-success-soft',
  warning: 'bg-warning-soft',
  danger: 'bg-danger-soft',
  info: 'bg-info-soft',
  sky: 'bg-sky-tint',
  'accent-blue': 'bg-notion-blue',
  'accent-coral': 'bg-coral',
  'accent-marigold': 'bg-marigold',
  'accent-midnight': 'bg-midnight',
  ink: 'bg-ink',
} as const

const GRID_COLUMN_CLASS = {
  1: 'grid-cols-1',
  2: 'grid-cols-1 @sm:grid-cols-2',
  3: 'grid-cols-1 @sm:grid-cols-2 @lg:grid-cols-3',
  4: 'grid-cols-1 @sm:grid-cols-2 @lg:grid-cols-4',
} as const

const SPACER_CLASS = {
  xs: 'h-1',
  sm: 'h-1.5',
  md: 'h-3',
  lg: 'h-5',
} as const

const HEADING_CLASS = {
  2: 'text-[16px] font-semibold leading-snug',
  3: 'text-[15px] font-semibold leading-snug',
  4: 'text-[14px] font-semibold leading-snug',
} as const

const TEXT_SIZE_CLASS = {
  sm: 'text-[13px]',
  md: 'text-[14px]',
  lg: 'text-[16px]',
  xl: 'text-[20px] leading-tight',
  '2xl': 'text-[28px] leading-tight tracking-[-0.02em]',
} as const

const FONT_CLASS = {
  sans: '',
  serif: 'font-serif',
  mono: 'font-mono',
} as const

const RADIUS_CLASS = {
  none: 'rounded-none',
  sm: 'rounded-md',
  md: 'rounded-lg',
  lg: 'rounded-xl',
} as const

const ELEVATION_CLASS = {
  none: '',
  subtle: 'shadow-sm',
} as const

const TEXT_EMPHASIS_CLASS = {
  normal: '',
  medium: 'font-medium',
  semibold: 'font-semibold',
} as const

const TEXT_ALIGN_CLASS = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
} as const

const TONE_TEXT_CLASS: Record<GenerativeUiTone, string> = {
  default: 'text-ink',
  muted: 'text-stone',
  success: 'text-success-strong',
  warning: 'text-warning-strong',
  danger: 'text-danger-strong',
  info: 'text-notion-blue',
  accent: 'text-notion-blue',
  inverse: 'text-white',
}

const STATUS_DOT_CLASS: Record<GenerativeUiStatusTone, string> = {
  neutral: 'bg-stone',
  success: 'bg-success',
  warning: 'bg-marigold',
  danger: 'bg-coral',
  info: 'bg-notion-blue',
}

const PROGRESS_BAR_CLASS: Record<GenerativeUiProgressTone, string> = {
  default: 'bg-notion-blue',
  success: 'bg-success',
  warning: 'bg-marigold',
  danger: 'bg-coral',
  accent: 'bg-notion-blue',
}

const BUTTON_VARIANT = {
  primary: 'default',
  secondary: 'secondary',
  ghost: 'ghost',
} as const

const controlClass =
  'h-9 w-full min-w-0 rounded-md border border-hairline bg-pure-white px-3 text-[14px] text-ink placeholder:text-stone focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-notion-blue disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-coral'

const selectClass = `${controlClass} cursor-pointer pr-8`

function layoutClass(
  props: GenerativeUiLayoutProps | undefined,
  defaults: {
    padding: 'none' | 'sm' | 'md'
    border: boolean
    background: keyof typeof BACKGROUND_CLASS
  },
): string {
  return cn(
    GAP_CLASS[props?.gap ?? 'md'],
    props?.align ? ALIGN_CLASS[props.align] : '',
    props?.justify ? JUSTIFY_CLASS[props.justify] : '',
    props?.width ? WIDTH_CLASS[props.width] : '',
    PADDING_CLASS[props?.padding ?? defaults.padding],
    (props?.border ?? defaults.border)
      ? 'rounded-lg border border-hairline'
      : '',
    BACKGROUND_CLASS[props?.background ?? defaults.background],
  )
}

function resolveNumericValue(
  value: GenerativeUiNumericValue,
  ctx: GenerativeUiRenderContext,
): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  const candidate =
    'state' in value
      ? ctx.state[value.state]
      : ctx.derived.values[value.derived]
  if (typeof candidate === 'number' && Number.isFinite(candidate)) {
    return candidate
  }
  if (typeof candidate === 'string') {
    const parsed = Number(candidate)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function compactLayoutProps(
  props: GenerativeUiLayoutProps | undefined,
  compact: boolean,
): GenerativeUiLayoutProps | undefined {
  if (!compact) return props
  return {
    gap: props?.gap === 'xs' ? 'xs' : 'sm',
    width: props?.width,
    padding: props?.padding,
    border: props?.border,
    background: props?.background,
  }
}

function StackPrimitive({ node, children }: PrimitiveProps<'Stack'>) {
  const { mode } = usePresentation()
  const compact = mode === 'compact'
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col',
        layoutClass(compactLayoutProps(node.props, compact), {
          padding: 'none',
          border: false,
          background: 'none',
        }),
      )}
    >
      {children}
    </div>
  )
}

function RowPrimitive({ node, children }: PrimitiveProps<'Row'>) {
  const { mode } = usePresentation()
  const compact = mode === 'compact'
  return (
    <div
      className={cn(
        'flex min-w-0',
        compact ? 'flex-col items-stretch' : 'flex-row flex-wrap',
        layoutClass(compactLayoutProps(node.props, compact), {
          padding: 'none',
          border: false,
          background: 'none',
        }),
      )}
    >
      {children}
    </div>
  )
}

function GridPrimitive({ node, children }: PrimitiveProps<'Grid'>) {
  const { mode } = usePresentation()
  const compact = mode === 'compact'
  return (
    <div
      className={cn(
        'grid min-w-0',
        GRID_COLUMN_CLASS[compact ? 1 : (node.props?.columns ?? 2)],
        layoutClass(compactLayoutProps(node.props, compact), {
          padding: 'none',
          border: false,
          background: 'none',
        }),
      )}
    >
      {children}
    </div>
  )
}

function ContainerPrimitive({ node, children }: PrimitiveProps<'Container'>) {
  const { mode, viewportOverride } = usePresentation()
  const compact = mode === 'compact'
  const content = (
    <div
      className={cn(
        'flex min-w-0 flex-col',
        layoutClass(compactLayoutProps(node.props, compact), {
          padding: compact ? 'sm' : 'md',
          border: true,
          background: 'surface',
        }),
        RADIUS_CLASS[node.props?.radius ?? 'md'],
        ELEVATION_CLASS[node.props?.elevation ?? 'none'],
      )}
    >
      {children}
    </div>
  )
  const viewport = viewportOverride ?? node.props?.viewport
  if (viewport) {
    return <VirtualViewport viewport={viewport}>{content}</VirtualViewport>
  }
  return content
}

function DividerPrimitive(_props: PrimitiveProps<'Divider'>) {
  return <hr className="w-full border-0 border-t border-hairline" />
}

function SpacerPrimitive({ node }: PrimitiveProps<'Spacer'>) {
  return (
    <div
      aria-hidden="true"
      className={SPACER_CLASS[node.props?.size ?? 'md']}
    />
  )
}

function TextPrimitive({ node, ctx }: PrimitiveProps<'Text'>) {
  const props: GenerativeUiTextProps = node.props ?? { text: '' }
  const color = props.color ?? (props.tone === 'muted' ? 'muted' : 'default')
  return (
    <p
      className={cn(
        'min-w-0 whitespace-pre-wrap leading-relaxed',
        TEXT_SIZE_CLASS[props.size ?? 'md'],
        FONT_CLASS[props.font ?? 'sans'],
        TEXT_EMPHASIS_CLASS[props.emphasis ?? 'normal'],
        TEXT_ALIGN_CLASS[props.align ?? 'left'],
        TONE_TEXT_CLASS[color],
      )}
    >
      {resolveGenerativeUiText(props.text, ctx.state, ctx.derived)}
    </p>
  )
}

function HeadingPrimitive({ node, ctx }: PrimitiveProps<'Heading'>) {
  const level = node.props?.level ?? 3
  const Tag = level === 2 ? 'h2' : level === 3 ? 'h3' : 'h4'
  return (
    <Tag
      className={cn(
        'min-w-0 text-ink',
        HEADING_CLASS[level],
        node.props?.align ? TEXT_ALIGN_CLASS[node.props.align] : '',
      )}
    >
      {resolveGenerativeUiText(node.props?.text, ctx.state, ctx.derived)}
    </Tag>
  )
}

function CaptionPrimitive({ node, ctx }: PrimitiveProps<'Caption'>) {
  return (
    <p
      className={cn(
        'min-w-0 whitespace-pre-wrap text-[12px] leading-snug text-stone',
        node.props?.align ? TEXT_ALIGN_CLASS[node.props.align] : '',
      )}
    >
      {resolveGenerativeUiText(node.props?.text, ctx.state, ctx.derived)}
    </p>
  )
}

function LabelPrimitive({ node, ctx }: PrimitiveProps<'Label'>) {
  return (
    <span className="min-w-0 text-[13px] font-medium leading-snug text-ink">
      {resolveGenerativeUiText(node.props?.text, ctx.state, ctx.derived)}
    </span>
  )
}

function MetricPrimitive({ node, ctx }: PrimitiveProps<'Metric'>) {
  const props = node.props
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-[12px] leading-snug text-stone">
        {resolveGenerativeUiText(props.label, ctx.state, ctx.derived)}
      </span>
      <span
        className={cn(
          'flex min-w-0 flex-wrap items-baseline gap-1.5 text-[24px] font-semibold leading-tight tracking-[-0.02em] tabular-nums',
          TONE_TEXT_CLASS[props.tone ?? 'default'],
        )}
      >
        <span className="min-w-0 break-words">
          {resolveGenerativeUiText(props.value, ctx.state, ctx.derived)}
        </span>
        {props.unit ? (
          <span className="text-[12px] font-normal text-stone">
            {props.unit}
          </span>
        ) : null}
      </span>
      {props.caption ? (
        <span className="text-[12px] leading-snug text-stone">
          {resolveGenerativeUiText(props.caption, ctx.state, ctx.derived)}
        </span>
      ) : null}
    </div>
  )
}

function ProgressPrimitive({ node, ctx }: PrimitiveProps<'Progress'>) {
  const props = node.props
  const max = props.max ?? 100
  const numeric = resolveNumericValue(props.value, ctx)
  const clamped = numeric === null ? 0 : Math.min(Math.max(numeric, 0), max)
  const percent = max === 0 ? 0 : Math.round((clamped / max) * 100)
  const showValue = props.showValue !== false
  const valueText =
    numeric === null
      ? '—'
      : `${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(numeric)}${props.unit ? ` ${props.unit}` : ''}`
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {props.label || showValue ? (
        <div className="flex min-w-0 items-baseline justify-between gap-3">
          {props.label ? (
            <span className="min-w-0 text-[13px] leading-snug text-ink">
              {resolveGenerativeUiText(props.label, ctx.state, ctx.derived)}
            </span>
          ) : (
            <span />
          )}
          {showValue ? (
            <span className="shrink-0 text-[12px] tabular-nums text-stone">
              {valueText}
              {numeric !== null && props.max !== undefined
                ? ` / ${new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 }).format(max)}`
                : ''}
            </span>
          ) : null}
        </div>
      ) : null}
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={clamped}
        aria-label={props.label ? undefined : 'Progres'}
        className="h-1.5 w-full overflow-hidden rounded-full bg-ink/10"
      >
        <div
          className={cn(
            'h-full rounded-full transition-[width] duration-200 ease-out',
            PROGRESS_BAR_CLASS[props.tone ?? 'default'],
          )}
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  )
}

function StatusPrimitive({ node, ctx }: PrimitiveProps<'Status'>) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px] leading-snug text-ink">
      <span
        aria-hidden="true"
        className={cn(
          'inline-block h-1.5 w-1.5 shrink-0 rounded-full',
          STATUS_DOT_CLASS[node.props.tone],
        )}
      />
      <span className="min-w-0">
        {resolveGenerativeUiText(node.props.label, ctx.state, ctx.derived)}
      </span>
    </span>
  )
}

function ButtonPrimitive({ node, ctx }: PrimitiveProps<'Button'>) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    },
    [],
  )
  const action = node.props.action
  const disabled = matchesGenerativeUiCondition(node.props.disabled, ctx.state)
  const handleClick = () => {
    if (disabled || !action) return
    if (action.type !== 'copyText') {
      ctx.dispatch(action)
      return
    }
    if (typeof navigator === 'undefined' || !navigator.clipboard) return
    void navigator.clipboard
      .writeText(action.text)
      .then(() => {
        setCopied(true)
        if (timerRef.current !== null) window.clearTimeout(timerRef.current)
        timerRef.current = window.setTimeout(() => setCopied(false), 1500)
      })
      .catch(() => {})
  }
  return (
    <Button
      type="button"
      size="sm"
      variant={BUTTON_VARIANT[node.props.variant ?? 'primary']}
      disabled={disabled || !action}
      onClick={handleClick}
      className="w-fit"
    >
      {copied ? 'Tersalin' : node.props.label}
    </Button>
  )
}

function CheckboxPrimitive({ node, ctx }: PrimitiveProps<'Checkbox'>) {
  const checked = Boolean(ctx.state[node.props.bind])
  const disabled = matchesGenerativeUiCondition(node.props.disabled, ctx.state)
  return (
    <label className="inline-flex min-w-0 cursor-pointer select-none items-start gap-2.5 text-[14px] leading-relaxed text-ink">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={() =>
          ctx.dispatch({ type: 'toggleState', path: node.props.bind })
        }
        className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border border-hairline accent-notion-blue disabled:cursor-not-allowed"
      />
      <span className="min-w-0 flex-1">{node.props.label}</span>
    </label>
  )
}

function TogglePrimitive({ node, ctx }: PrimitiveProps<'Toggle'>) {
  const checked = Boolean(ctx.state[node.props.bind])
  const disabled = matchesGenerativeUiCondition(node.props.disabled, ctx.state)
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() =>
        ctx.dispatch({ type: 'toggleState', path: node.props.bind })
      }
      className="inline-flex min-w-0 cursor-pointer items-center gap-2.5 text-left text-[14px] leading-relaxed text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-notion-blue disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span
        aria-hidden="true"
        className={cn(
          'relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full transition-colors duration-200',
          checked ? 'bg-notion-blue' : 'bg-ink/20',
        )}
      >
        <span
          className={cn(
            'inline-block h-3.5 w-3.5 rounded-full bg-pure-white transition-transform duration-200',
            checked ? 'translate-x-[15px]' : 'translate-x-[2px]',
          )}
        />
      </span>
      <span className="min-w-0">{node.props.label}</span>
    </button>
  )
}

function InputPrimitive({ node, ctx }: PrimitiveProps<'Input'>) {
  const inputId = useId()
  const [touched, setTouched] = useState(false)
  const value = String(ctx.state[node.props.bind] ?? '')
  const disabled = matchesGenerativeUiCondition(node.props.disabled, ctx.state)
  const invalid = Boolean(node.props.required) && value.trim().length === 0
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {node.props.label ? (
        <label
          htmlFor={inputId}
          className="text-[13px] font-medium leading-snug text-ink"
        >
          {node.props.label}
        </label>
      ) : null}
      <input
        id={inputId}
        type={node.props.inputType === 'number' ? 'number' : 'text'}
        inputMode={node.props.inputType === 'number' ? 'decimal' : undefined}
        value={value}
        placeholder={node.props.placeholder}
        disabled={disabled}
        aria-label={node.props.label ?? node.props.bind}
        aria-invalid={touched && invalid ? true : undefined}
        aria-required={node.props.required || undefined}
        onBlur={() => setTouched(true)}
        onChange={(event) =>
          ctx.dispatch({
            type: 'setState',
            path: node.props.bind,
            value: event.target.value,
          })
        }
        className={controlClass}
      />
      {touched && invalid ? (
        <span className="text-[12px] leading-snug text-danger-strong">
          Wajib diisi.
        </span>
      ) : null}
    </div>
  )
}

function NumericInputPrimitive({ node, ctx }: PrimitiveProps<'NumericInput'>) {
  const inputId = useId()
  const stateValue =
    typeof ctx.state[node.props.bind] === 'number'
      ? (ctx.state[node.props.bind] as number)
      : 0
  const [text, setText] = useState(() => String(stateValue))
  const [focused, setFocused] = useState(false)
  const disabled = matchesGenerativeUiCondition(node.props.disabled, ctx.state)
  const { min, max, required } = node.props

  useEffect(() => {
    if (!focused) setText(String(stateValue))
  }, [stateValue, focused])

  const trimmed = text.trim()
  const parsed = trimmed.length === 0 ? null : Number(trimmed)
  const numeric = parsed !== null && Number.isFinite(parsed) ? parsed : null
  const outOfRange =
    numeric !== null &&
    ((min !== undefined && numeric < min) ||
      (max !== undefined && numeric > max))
  const invalid = required
    ? trimmed.length === 0 || numeric === null || outOfRange
    : trimmed.length > 0 && (numeric === null || outOfRange)
  let message: string | null = null
  if (invalid) {
    if (trimmed.length === 0) message = 'Wajib diisi.'
    else if (numeric === null) message = 'Masukkan angka yang valid.'
    else if (min !== undefined && max !== undefined) {
      message = `Nilai harus antara ${min} dan ${max}.`
    } else if (min !== undefined) message = `Nilai minimal ${min}.`
    else message = `Nilai maksimal ${max}.`
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {node.props.label ? (
        <label
          htmlFor={inputId}
          className="text-[13px] font-medium leading-snug text-ink"
        >
          {node.props.label}
        </label>
      ) : null}
      <div className="flex min-w-0 items-center gap-2">
        <input
          id={inputId}
          type="number"
          inputMode="decimal"
          value={text}
          min={min}
          max={max}
          step={node.props.step ?? 'any'}
          placeholder={node.props.placeholder}
          disabled={disabled}
          aria-label={node.props.label ?? node.props.bind}
          aria-invalid={invalid ? true : undefined}
          aria-required={required || undefined}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false)
            if (numeric === null || outOfRange) setText(String(stateValue))
          }}
          onChange={(event) => {
            const raw = event.target.value
            setText(raw)
            const next = raw.trim().length === 0 ? null : Number(raw)
            if (next === null || !Number.isFinite(next)) return
            if (min !== undefined && next < min) return
            if (max !== undefined && next > max) return
            ctx.dispatch({
              type: 'setState',
              path: node.props.bind,
              value: next,
            })
          }}
          className={controlClass}
        />
        {node.props.unit ? (
          <span className="shrink-0 text-[12px] text-stone">
            {node.props.unit}
          </span>
        ) : null}
      </div>
      {message ? (
        <span className="text-[12px] leading-snug text-danger-strong">
          {message}
        </span>
      ) : null}
    </div>
  )
}

function TextareaPrimitive({ node, ctx }: PrimitiveProps<'Textarea'>) {
  const inputId = useId()
  const [touched, setTouched] = useState(false)
  const value = String(ctx.state[node.props.bind] ?? '')
  const disabled = matchesGenerativeUiCondition(node.props.disabled, ctx.state)
  const invalid = Boolean(node.props.required) && value.trim().length === 0
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {node.props.label ? (
        <label
          htmlFor={inputId}
          className="text-[13px] font-medium leading-snug text-ink"
        >
          {node.props.label}
        </label>
      ) : null}
      <textarea
        id={inputId}
        rows={node.props.rows ?? 3}
        value={value}
        placeholder={node.props.placeholder}
        disabled={disabled}
        aria-label={node.props.label ?? node.props.bind}
        aria-invalid={touched && invalid ? true : undefined}
        aria-required={node.props.required || undefined}
        onBlur={() => setTouched(true)}
        onChange={(event) =>
          ctx.dispatch({
            type: 'setState',
            path: node.props.bind,
            value: event.target.value,
          })
        }
        className={cn(controlClass, 'h-auto min-h-16 resize-y py-2')}
      />
      {touched && invalid ? (
        <span className="text-[12px] leading-snug text-danger-strong">
          Wajib diisi.
        </span>
      ) : null}
    </div>
  )
}

function SelectPrimitive({ node, ctx }: PrimitiveProps<'Select'>) {
  const inputId = useId()
  const current = String(ctx.state[node.props.bind] ?? '')
  const disabled = matchesGenerativeUiCondition(node.props.disabled, ctx.state)
  const hasValue = node.props.options.some((option) => option.value === current)
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {node.props.label ? (
        <label
          htmlFor={inputId}
          className="text-[13px] font-medium leading-snug text-ink"
        >
          {node.props.label}
        </label>
      ) : null}
      <select
        id={inputId}
        value={hasValue ? current : ''}
        disabled={disabled}
        aria-label={node.props.label ?? node.props.bind}
        onChange={(event) =>
          ctx.dispatch({
            type: 'setState',
            path: node.props.bind,
            value: event.target.value,
          })
        }
        className={selectClass}
      >
        {!hasValue ? (
          <option value="" disabled>
            {node.props.placeholder ?? 'Pilih…'}
          </option>
        ) : null}
        {node.props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  )
}

function RadioGroupPrimitive({ node, ctx }: PrimitiveProps<'RadioGroup'>) {
  const name = useId()
  const current = String(ctx.state[node.props.bind] ?? '')
  const disabled = matchesGenerativeUiCondition(node.props.disabled, ctx.state)
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
      {node.props.label ? (
        <legend className="mb-1 p-0 text-[13px] font-medium leading-snug text-ink">
          {node.props.label}
        </legend>
      ) : null}
      {node.props.options.map((option, index) => {
        const inputId = `${name}-${index}`
        return (
          <label
            key={option.value}
            htmlFor={inputId}
            className="inline-flex min-w-0 cursor-pointer items-start gap-2.5 text-[14px] leading-relaxed text-ink"
          >
            <input
              id={inputId}
              type="radio"
              name={name}
              checked={current === option.value}
              disabled={disabled}
              onChange={() =>
                ctx.dispatch({
                  type: 'setState',
                  path: node.props.bind,
                  value: option.value,
                })
              }
              className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-notion-blue disabled:cursor-not-allowed"
            />
            <span className="min-w-0 flex-1">{option.label}</span>
          </label>
        )
      })}
    </fieldset>
  )
}

function SliderPrimitive({ node, ctx }: PrimitiveProps<'Slider'>) {
  const inputId = useId()
  const raw =
    typeof ctx.state[node.props.bind] === 'number'
      ? (ctx.state[node.props.bind] as number)
      : node.props.min
  const value = Math.min(Math.max(raw, node.props.min), node.props.max)
  const disabled = matchesGenerativeUiCondition(node.props.disabled, ctx.state)
  const showValue = node.props.showValue !== false
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {node.props.label || showValue ? (
        <div className="flex min-w-0 items-baseline justify-between gap-3">
          {node.props.label ? (
            <label
              htmlFor={inputId}
              className="min-w-0 text-[13px] font-medium leading-snug text-ink"
            >
              {node.props.label}
            </label>
          ) : (
            <span />
          )}
          {showValue ? (
            <span className="shrink-0 text-[12px] tabular-nums text-stone">
              {new Intl.NumberFormat('id-ID', {
                maximumFractionDigits: 2,
              }).format(value)}
              {node.props.unit ? ` ${node.props.unit}` : ''}
            </span>
          ) : null}
        </div>
      ) : null}
      <input
        id={inputId}
        type="range"
        min={node.props.min}
        max={node.props.max}
        step={node.props.step ?? 1}
        value={value}
        disabled={disabled}
        aria-label={node.props.label ?? node.props.bind}
        onChange={(event) =>
          ctx.dispatch({
            type: 'setState',
            path: node.props.bind,
            value: Number(event.target.value),
          })
        }
        className="h-5 w-full min-w-0 cursor-pointer accent-notion-blue disabled:cursor-not-allowed"
      />
    </div>
  )
}

function SegmentedControlPrimitive({
  node,
  ctx,
}: PrimitiveProps<'SegmentedControl'>) {
  const current = String(ctx.state[node.props.bind] ?? '')
  const disabled = matchesGenerativeUiCondition(node.props.disabled, ctx.state)
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {node.props.label ? (
        <span className="text-[13px] font-medium leading-snug text-ink">
          {node.props.label}
        </span>
      ) : null}
      <fieldset className="m-0 inline-flex w-fit max-w-full flex-wrap rounded-md border border-hairline p-0.5">
        <legend className="sr-only">
          {node.props.label ?? node.props.bind}
        </legend>
        {node.props.options.map((option) => {
          const active = option.value === current
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              onClick={() =>
                ctx.dispatch({
                  type: 'setState',
                  path: node.props.bind,
                  value: option.value,
                })
              }
              className={cn(
                'h-7 min-w-0 rounded px-2.5 text-[12px] transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-notion-blue disabled:cursor-not-allowed disabled:opacity-60',
                active
                  ? 'bg-ink/10 font-medium text-ink'
                  : 'text-stone hover:text-ink',
              )}
            >
              {option.label}
            </button>
          )
        })}
      </fieldset>
    </div>
  )
}

function TabsPrimitive({ node, ctx, children }: PrimitiveProps<'Tabs'>) {
  const baseId = useId()
  const tabs =
    node.children?.filter(
      (child): child is GenerativeUiNodeOf<'Tab'> =>
        child.type === 'Tab' &&
        isGenerativeUiNodeVisible(child.visible, ctx.state),
    ) ?? []
  const active = String(ctx.state[node.props.bind] ?? '')
  const activeTab = tabs.find((tab) => tab.props.value === active) ?? tabs[0]
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const variant = node.props.variant ?? 'line'

  const focusTab = (value: string) => {
    const element = tabRefs.current[value]
    if (element) element.focus()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (!activeTab || tabs.length === 0) return
    const currentIndex = tabs.findIndex(
      (tab) => tab.props.value === activeTab.props.value,
    )
    let nextIndex = currentIndex
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % tabs.length
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = tabs.length - 1
    } else {
      return
    }
    event.preventDefault()
    const nextTab = tabs[nextIndex]
    if (!nextTab) return
    ctx.dispatch({
      type: 'setState',
      path: node.props.bind,
      value: nextTab.props.value,
    })
    focusTab(nextTab.props.value)
  }

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <div
        role="tablist"
        aria-label={node.props.label ?? 'Tab'}
        className={cn(
          'flex min-w-0 flex-wrap items-center',
          variant === 'pills' ? 'gap-1' : 'gap-3 border-b border-hairline',
        )}
      >
        {tabs.map((tab, index) => {
          const selected = tab.props.value === activeTab?.props.value
          const tabId = `${baseId}-tab-${index}`
          return (
            <button
              key={tab.props.value}
              ref={(element) => {
                tabRefs.current[tab.props.value] = element
              }}
              id={tabId}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() =>
                ctx.dispatch({
                  type: 'setState',
                  path: node.props.bind,
                  value: tab.props.value,
                })
              }
              onKeyDown={handleKeyDown}
              className={cn(
                'min-w-0 rounded-sm text-[13px] transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-notion-blue',
                variant === 'pills'
                  ? cn(
                      'h-7 px-2.5',
                      selected
                        ? 'bg-ink/10 font-medium text-ink'
                        : 'text-stone hover:text-ink',
                    )
                  : cn(
                      '-mb-px border-b-2 px-0.5 pb-1.5 pt-0.5',
                      selected
                        ? 'border-notion-blue font-medium text-ink'
                        : 'border-transparent text-stone hover:text-ink',
                    ),
              )}
            >
              {tab.props.label}
            </button>
          )
        })}
      </div>
      <div
        role="tabpanel"
        aria-labelledby={
          activeTab ? `${baseId}-tab-${tabs.indexOf(activeTab)}` : undefined
        }
        className="min-w-0"
      >
        {children}
      </div>
    </div>
  )
}

function TabPrimitive({ children }: PrimitiveProps<'Tab'>) {
  return <div className="min-w-0">{children}</div>
}

export type GenerativeUiRegistry = {
  [K in ComponentType]: (props: PrimitiveProps<K>) => ReactNode
}

export const GENERATIVE_UI_REGISTRY: GenerativeUiRegistry = {
  Stack: StackPrimitive,
  Row: RowPrimitive,
  Grid: GridPrimitive,
  Container: ContainerPrimitive,
  Divider: DividerPrimitive,
  Spacer: SpacerPrimitive,
  Text: TextPrimitive,
  Heading: HeadingPrimitive,
  Caption: CaptionPrimitive,
  Label: LabelPrimitive,
  Metric: MetricPrimitive,
  Progress: ProgressPrimitive,
  Status: StatusPrimitive,
  Button: ButtonPrimitive,
  Checkbox: CheckboxPrimitive,
  Toggle: TogglePrimitive,
  Input: InputPrimitive,
  NumericInput: NumericInputPrimitive,
  Textarea: TextareaPrimitive,
  Select: SelectPrimitive,
  RadioGroup: RadioGroupPrimitive,
  Slider: SliderPrimitive,
  SegmentedControl: SegmentedControlPrimitive,
  Tabs: TabsPrimitive,
  Tab: TabPrimitive,
  Svg: ({ node, ctx }) => (
    <SvgCanvas
      doc={{
        viewBox: node.props.viewBox,
        elements: node.props.elements,
        title: node.props.title,
        description: node.props.description,
        background: node.props.background,
      }}
      namespace={ctx.namespace}
      ctx={ctx}
      maxHeight={node.props.maxHeight}
    />
  ),
  Plot: ({ node, ctx }) => <PlotView props={node.props} ctx={ctx} />,
  Checklist: ({ node }) => <ChecklistBlock props={node.props} />,
  Quiz: ({ node }) => <QuizView props={node.props} />,
  Chart: ({ node }) => <ChartView props={node.props} />,
  Table: ({ node }) => <DataTableView props={node.props} />,
}
