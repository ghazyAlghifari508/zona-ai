import { type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type {
  ComponentType,
  GenerativeUiAction,
  GenerativeUiNodeOf,
} from '@/lib/generative-ui/schema'
import {
  type GenerativeUiState,
  resolveGenerativeUiText,
} from '@/lib/generative-ui/state'
import { cn } from '@/lib/utils'

export type GenerativeUiRenderContext = {
  state: GenerativeUiState
  dispatch: (action: GenerativeUiAction) => void
}

type PrimitiveProps<T extends ComponentType> = {
  node: GenerativeUiNodeOf<T>
  ctx: GenerativeUiRenderContext
  children?: ReactNode
}

type Gap = 'sm' | 'md' | 'lg'

const GAP_CLASS: Record<Gap, string> = {
  sm: 'gap-1.5',
  md: 'gap-3',
  lg: 'gap-5',
}

const GRID_COLUMN_CLASS = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-2 sm:grid-cols-3',
} as const

const SPACER_CLASS = {
  sm: 'h-1.5',
  md: 'h-3',
  lg: 'h-5',
} as const

const HEADING_CLASS = {
  2: 'text-[16px] font-semibold leading-snug',
  3: 'text-[15px] font-semibold leading-snug',
  4: 'text-[14px] font-semibold leading-snug',
} as const

const BUTTON_VARIANT = {
  primary: 'default',
  secondary: 'secondary',
  ghost: 'ghost',
} as const

const inputClass =
  'h-9 w-full min-w-0 rounded-md border border-hairline bg-pure-white px-3 text-[14px] text-ink placeholder:text-stone focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-notion-blue'

function StackPrimitive({ node, children }: PrimitiveProps<'Stack'>) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col',
        GAP_CLASS[node.props?.gap ?? 'md'],
      )}
    >
      {children}
    </div>
  )
}

function RowPrimitive({ node, children }: PrimitiveProps<'Row'>) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-wrap items-center',
        GAP_CLASS[node.props?.gap ?? 'md'],
      )}
    >
      {children}
    </div>
  )
}

function GridPrimitive({ node, children }: PrimitiveProps<'Grid'>) {
  return (
    <div
      className={cn(
        'grid min-w-0',
        GRID_COLUMN_CLASS[node.props?.columns ?? 2],
        GAP_CLASS[node.props?.gap ?? 'md'],
      )}
    >
      {children}
    </div>
  )
}

function ContainerPrimitive({ node, children }: PrimitiveProps<'Container'>) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col rounded-lg border border-hairline bg-pure-white p-3',
        GAP_CLASS[node.props?.gap ?? 'md'],
      )}
    >
      {children}
    </div>
  )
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
  const text = resolveGenerativeUiText(node.props?.text, ctx.state)
  return (
    <p
      className={cn(
        'min-w-0 whitespace-pre-wrap text-[14px] leading-relaxed',
        node.props?.tone === 'muted' ? 'text-stone' : 'text-ink',
      )}
    >
      {text}
    </p>
  )
}

function HeadingPrimitive({ node, ctx }: PrimitiveProps<'Heading'>) {
  const level = node.props?.level ?? 3
  const Tag = level === 2 ? 'h2' : level === 3 ? 'h3' : 'h4'
  return (
    <Tag className={cn('min-w-0 text-ink', HEADING_CLASS[level])}>
      {resolveGenerativeUiText(node.props?.text, ctx.state)}
    </Tag>
  )
}

function CaptionPrimitive({ node, ctx }: PrimitiveProps<'Caption'>) {
  return (
    <p className="min-w-0 whitespace-pre-wrap text-[12px] leading-snug text-stone">
      {resolveGenerativeUiText(node.props?.text, ctx.state)}
    </p>
  )
}

function LabelPrimitive({ node, ctx }: PrimitiveProps<'Label'>) {
  return (
    <span className="min-w-0 text-[13px] font-medium leading-snug text-ink">
      {resolveGenerativeUiText(node.props?.text, ctx.state)}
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
  const handleClick = () => {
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
      onClick={handleClick}
      className="w-fit"
    >
      {copied ? 'Tersalin' : node.props.label}
    </Button>
  )
}

function CheckboxPrimitive({ node, ctx }: PrimitiveProps<'Checkbox'>) {
  const checked = Boolean(ctx.state[node.props.bind])
  return (
    <label className="inline-flex min-w-0 cursor-pointer select-none items-start gap-2.5 text-[14px] leading-relaxed text-ink">
      <input
        type="checkbox"
        checked={checked}
        onChange={() =>
          ctx.dispatch({ type: 'toggleState', path: node.props.bind })
        }
        className="mt-1 h-4 w-4 shrink-0 cursor-pointer rounded border border-hairline accent-notion-blue"
      />
      <span className="min-w-0 flex-1">{node.props.label}</span>
    </label>
  )
}

function InputPrimitive({ node, ctx }: PrimitiveProps<'Input'>) {
  const inputId = useId()
  const value = String(ctx.state[node.props.bind] ?? '')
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
        aria-label={node.props.label ?? node.props.bind}
        onChange={(event) =>
          ctx.dispatch({
            type: 'setState',
            path: node.props.bind,
            value: event.target.value,
          })
        }
        className={inputClass}
      />
    </div>
  )
}

export type GenerativeUiRegistry = {
  Stack: typeof StackPrimitive
  Row: typeof RowPrimitive
  Grid: typeof GridPrimitive
  Container: typeof ContainerPrimitive
  Divider: typeof DividerPrimitive
  Spacer: typeof SpacerPrimitive
  Text: typeof TextPrimitive
  Heading: typeof HeadingPrimitive
  Caption: typeof CaptionPrimitive
  Label: typeof LabelPrimitive
  Button: typeof ButtonPrimitive
  Checkbox: typeof CheckboxPrimitive
  Input: typeof InputPrimitive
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
  Button: ButtonPrimitive,
  Checkbox: CheckboxPrimitive,
  Input: InputPrimitive,
}
