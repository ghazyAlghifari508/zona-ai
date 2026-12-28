import { type CSSProperties, type ReactNode, useMemo } from 'react'
import type { DerivedEvaluation } from '@/lib/generative-ui/calc'
import type { GenerativeUiState } from '@/lib/generative-ui/state'
import {
  collectSvgIds,
  matchesSvgCondition,
  namespaceSvgId,
  normalizeSvgViewBox,
  resolveSvgPaint,
  resolveSvgRef,
  type SvgDocument,
  type SvgNode,
  type SvgNumericValue,
  type SvgPointsValue,
  type SvgProps,
  type SvgStringValue,
  type SvgTransformValue,
} from '@/lib/generative-ui/svg'
import type { AnimationOverride } from '@/lib/generative-ui/visual-schema'
import { cn } from '@/lib/utils'
import { usePresentation } from './presentation-context'

export type SvgRenderContext = {
  state: GenerativeUiState
  derived: DerivedEvaluation
}

type RenderState = {
  ctx: SvgRenderContext
  namespace: string
  ids: ReadonlySet<string>
  overrides: Record<string, AnimationOverride>
  animate: boolean
}

const EMPTY_CONTEXT: SvgRenderContext = {
  state: {},
  derived: { values: {}, errors: {} },
}

function resolveNumber(
  value: SvgNumericValue | undefined,
  ctx: SvgRenderContext,
): number | undefined {
  if (value === undefined) return undefined
  if (typeof value === 'number')
    return Number.isFinite(value) ? value : undefined
  const raw =
    'state' in value
      ? ctx.state[value.state]
      : ctx.derived.values[value.derived]
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw
  if (typeof raw === 'string') {
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

function resolveString(
  value: SvgStringValue | undefined,
  ctx: SvgRenderContext,
): string | undefined {
  if (value === undefined) return undefined
  if (typeof value === 'string') return value
  const raw =
    'state' in value
      ? ctx.state[value.state]
      : ctx.derived.values[value.derived]
  if (raw === undefined) return undefined
  return typeof raw === 'string' ? raw : String(raw)
}

function numberAttr(
  value: SvgNumericValue | undefined,
  ctx: SvgRenderContext,
): number | undefined {
  return resolveNumber(value, ctx)
}

function paintAttr(
  value: SvgStringValue | undefined,
  state: RenderState,
): string | undefined {
  const resolved = resolveString(value, state.ctx)
  if (resolved === undefined) return undefined
  return resolveSvgPaint(resolved, state.namespace, state.ids)
}

function pointsAttr(
  value: SvgPointsValue | undefined,
  ctx: SvgRenderContext,
): string | undefined {
  if (value === undefined) return undefined
  if (typeof value === 'string') return value
  const parts: string[] = []
  for (const item of value) {
    if (typeof item === 'string') {
      parts.push(item)
      continue
    }
    const resolved = resolveNumber(item, ctx)
    if (resolved === undefined) return undefined
    parts.push(String(resolved))
  }
  return parts.join(' ')
}

function transformFromProps(
  transform: SvgTransformValue | undefined,
  rotation: number | undefined,
  rotateOrigin: [number, number] | undefined,
  override: AnimationOverride | undefined,
  center: { x: number; y: number },
): string | undefined {
  const parts: string[] = []
  if (typeof transform === 'string') parts.push(transform)
  if (transform && typeof transform !== 'string' && transform.translate) {
    parts.push(`translate(${transform.translate[0]} ${transform.translate[1]})`)
  }
  if (
    transform &&
    typeof transform !== 'string' &&
    transform.rotate !== undefined
  )
    parts.push(`rotate(${transform.rotate})`)
  if (
    transform &&
    typeof transform !== 'string' &&
    transform.scale !== undefined
  ) {
    parts.push(
      typeof transform.scale === 'number'
        ? `scale(${transform.scale})`
        : `scale(${transform.scale[0]} ${transform.scale[1]})`,
    )
  }
  if (rotation !== undefined) {
    const origin = rotateOrigin ?? [center.x, center.y]
    parts.push(`rotate(${rotation} ${origin[0]} ${origin[1]})`)
  }
  if (override?.x !== undefined || override?.y !== undefined) {
    parts.push(`translate(${override.x ?? 0} ${override.y ?? 0})`)
  }
  if (override?.scale !== undefined) parts.push(`scale(${override.scale})`)
  return parts.length > 0 ? parts.join(' ') : undefined
}

function nodeCenter(
  props: SvgProps,
  ctx: SvgRenderContext,
): { x: number; y: number } {
  const x = numberAttr(props.x, ctx) ?? numberAttr(props.cx, ctx) ?? 0
  const y = numberAttr(props.y, ctx) ?? numberAttr(props.cy, ctx) ?? 0
  const width = numberAttr(props.width, ctx) ?? 0
  const height = numberAttr(props.height, ctx) ?? 0
  return { x: x + width / 2, y: y + height / 2 }
}

function animationStyle(
  override: AnimationOverride | undefined,
  animate: boolean,
): CSSProperties | undefined {
  if (!override || !animate) return undefined
  return {
    transition: 'opacity 240ms ease, fill 240ms ease, stroke 240ms ease',
  }
}

type CommonAttrs = {
  fill?: string
  stroke?: string
  strokeWidth?: number
  opacity?: number
  fillOpacity?: number
  strokeOpacity?: number
  strokeLinecap?: SvgProps['strokeLinecap']
  strokeLinejoin?: SvgProps['strokeLinejoin']
  fillRule?: SvgProps['fillRule']
  transform?: string
  strokeDasharray?: string
  clipPath?: string
  markerStart?: string
  markerEnd?: string
  style?: CSSProperties
}

function cssRefUrl(value: string, state: RenderState): string | undefined {
  const ref = resolveSvgRef(value, state.namespace, state.ids)
  return ref ? `url(${ref})` : undefined
}

function commonAttrs(
  props: SvgProps,
  state: RenderState,
  override: AnimationOverride | undefined,
): CommonAttrs {
  const center = nodeCenter(props, state.ctx)
  const fill =
    override?.fill !== undefined
      ? resolveSvgPaint(override.fill, state.namespace, state.ids)
      : paintAttr(props.fill, state)
  const stroke =
    override?.stroke !== undefined
      ? resolveSvgPaint(override.stroke, state.namespace, state.ids)
      : paintAttr(props.stroke, state)
  return {
    fill,
    stroke,
    strokeWidth:
      override?.strokeWidth ?? numberAttr(props.strokeWidth, state.ctx),
    opacity: override?.opacity ?? numberAttr(props.opacity, state.ctx),
    fillOpacity: numberAttr(props.fillOpacity, state.ctx),
    strokeOpacity: numberAttr(props.strokeOpacity, state.ctx),
    strokeLinecap: props.strokeLinecap,
    strokeLinejoin: props.strokeLinejoin,
    fillRule: props.fillRule,
    strokeDasharray: props.strokeDasharray,
    transform: transformFromProps(
      props.transform,
      numberAttr(props.rotation, state.ctx),
      props.rotateOrigin,
      override,
      center,
    ),
    clipPath: props.clipPath ? cssRefUrl(props.clipPath, state) : undefined,
    markerStart: props.markerStart
      ? cssRefUrl(props.markerStart, state)
      : undefined,
    markerEnd: props.markerEnd ? cssRefUrl(props.markerEnd, state) : undefined,
    style: animationStyle(override, state.animate),
  }
}

function svgNodeKey(node: SvgNode): string {
  const props = node.props
  return (
    node.id ??
    props?.id ??
    `${node.type}:${props?.content ?? props?.d ?? (Array.isArray(props?.points) ? props.points.join(',') : props?.points) ?? props?.x ?? ''}:${props?.y ?? ''}`
  )
}

function uniqueKeys(nodes: SvgNode[]): string[] {
  const seen = new Map<string, number>()
  return nodes.map((node) => {
    const base = svgNodeKey(node)
    const occurrence = seen.get(base) ?? 0
    seen.set(base, occurrence + 1)
    return occurrence === 0 ? base : `${base}#${occurrence}`
  })
}

function renderChildren(node: SvgNode, state: RenderState): ReactNode {
  const children = node.children ?? []
  const keys = uniqueKeys(children)
  return children.map((child, position) => (
    <SvgNodeView key={keys[position]} node={child} state={state} />
  ))
}

function SvgNodeView({ node, state }: { node: SvgNode; state: RenderState }) {
  if (!matchesSvgCondition(node.visible, state.ctx.state)) return null
  const props = node.props ?? {}
  const rawId = node.id ?? props.id
  const override = rawId ? state.overrides[rawId] : undefined
  const attrs = commonAttrs(props, state, override)
  const id = rawId ? namespaceSvgId(state.namespace, rawId) : undefined
  const children = renderChildren(node, state)

  switch (node.type) {
    case 'g':
      return (
        <g {...attrs} id={id}>
          {children}
        </g>
      )
    case 'rect':
      return (
        <rect
          {...attrs}
          id={id}
          x={numberAttr(props.x, state.ctx)}
          y={numberAttr(props.y, state.ctx)}
          width={numberAttr(props.width, state.ctx)}
          height={numberAttr(props.height, state.ctx)}
          rx={numberAttr(props.rx, state.ctx)}
          ry={numberAttr(props.ry, state.ctx)}
        />
      )
    case 'circle':
      return (
        <circle
          {...attrs}
          id={id}
          cx={numberAttr(props.cx, state.ctx)}
          cy={numberAttr(props.cy, state.ctx)}
          r={numberAttr(props.r, state.ctx)}
        />
      )
    case 'ellipse':
      return (
        <ellipse
          {...attrs}
          id={id}
          cx={numberAttr(props.cx, state.ctx)}
          cy={numberAttr(props.cy, state.ctx)}
          rx={numberAttr(props.rx, state.ctx)}
          ry={numberAttr(props.ry, state.ctx)}
        />
      )
    case 'line':
      return (
        <line
          {...attrs}
          id={id}
          x1={numberAttr(props.x1, state.ctx)}
          y1={numberAttr(props.y1, state.ctx)}
          x2={numberAttr(props.x2, state.ctx)}
          y2={numberAttr(props.y2, state.ctx)}
        />
      )
    case 'polyline':
      return (
        <polyline
          {...attrs}
          id={id}
          points={pointsAttr(props.points, state.ctx)}
        />
      )
    case 'polygon':
      return (
        <polygon
          {...attrs}
          id={id}
          points={pointsAttr(props.points, state.ctx)}
        />
      )
    case 'path':
      return <path {...attrs} id={id} d={props.d} />
    case 'text': {
      const content =
        override?.content ?? resolveString(props.content, state.ctx) ?? ''
      return (
        <text
          {...attrs}
          id={id}
          x={numberAttr(props.x, state.ctx)}
          y={numberAttr(props.y, state.ctx)}
          textAnchor={props.textAnchor}
          dominantBaseline={props.dominantBaseline}
          fontSize={numberAttr(props.fontSize, state.ctx)}
          fontWeight={props.fontWeight}
        >
          {content}
          {children}
        </text>
      )
    }
    case 'tspan':
      return (
        <tspan
          {...attrs}
          id={id}
          x={numberAttr(props.x, state.ctx)}
          y={numberAttr(props.y, state.ctx)}
          dx={numberAttr(props.dx, state.ctx)}
          dy={numberAttr(props.dy, state.ctx)}
          textAnchor={props.textAnchor}
          dominantBaseline={props.dominantBaseline}
          fontSize={numberAttr(props.fontSize, state.ctx)}
          fontWeight={props.fontWeight}
        >
          {resolveString(props.content, state.ctx) ?? ''}
          {children}
        </tspan>
      )
    case 'defs':
      return <defs id={id}>{children}</defs>
    case 'clipPath':
      return <clipPath id={id}>{children}</clipPath>
    case 'marker':
      return (
        <marker
          id={id}
          markerWidth={numberAttr(props.markerWidth, state.ctx) ?? 8}
          markerHeight={numberAttr(props.markerHeight, state.ctx) ?? 8}
          refX={numberAttr(props.refX, state.ctx) ?? 4}
          refY={numberAttr(props.refY, state.ctx) ?? 4}
          orient={props.orient ?? 'auto'}
          markerUnits="strokeWidth"
        >
          {children}
        </marker>
      )
    case 'linearGradient':
      return (
        <linearGradient
          id={id}
          x1={numberAttr(props.x1, state.ctx)}
          y1={numberAttr(props.y1, state.ctx)}
          x2={numberAttr(props.x2, state.ctx)}
          y2={numberAttr(props.y2, state.ctx)}
          gradientUnits={props.gradientUnits}
        >
          {children}
        </linearGradient>
      )
    case 'radialGradient':
      return (
        <radialGradient
          id={id}
          cx={numberAttr(props.cx, state.ctx)}
          cy={numberAttr(props.cy, state.ctx)}
          r={numberAttr(props.r, state.ctx)}
          gradientUnits={props.gradientUnits}
        >
          {children}
        </radialGradient>
      )
    case 'stop':
      return (
        <stop
          offset={`${props.offset ?? 0}%`}
          stopColor={paintAttr(props.stopColor, state) ?? 'currentColor'}
          stopOpacity={numberAttr(props.stopOpacity, state.ctx)}
        />
      )
  }
}

const MAX_HEIGHT_CLASS = {
  240: 'max-h-[240px]',
  360: 'max-h-[360px]',
  520: 'max-h-[520px]',
} as const

export function SvgCanvas({
  doc,
  namespace,
  ctx = EMPTY_CONTEXT,
  overrides = {},
  animate = false,
  maxHeight,
}: {
  doc: SvgDocument
  namespace: string
  ctx?: SvgRenderContext
  overrides?: Record<string, AnimationOverride>
  animate?: boolean
  maxHeight?: 240 | 360 | 520
}) {
  const ids = useMemo(() => collectSvgIds(doc), [doc])
  const { expanded } = usePresentation()
  const state: RenderState = { ctx, namespace, ids, overrides, animate }
  const { minX, minY, width, height } = normalizeSvgViewBox(doc.viewBox)
  const label = doc.title ?? 'Visualisasi SVG'
  return (
    <svg
      viewBox={`${minX} ${minY} ${width} ${height}`}
      role="img"
      aria-label={label}
      preserveAspectRatio="xMidYMid meet"
      style={{ maxWidth: `${width}px` }}
      // The expanded viewer centres the drawing and sizes it by zoom instead
      // of the inline height cap.
      className={cn(
        'h-auto w-full',
        expanded
          ? 'mx-auto block'
          : maxHeight
            ? MAX_HEIGHT_CLASS[maxHeight]
            : undefined,
      )}
    >
      {doc.title ? <title>{doc.title}</title> : null}
      {doc.description ? <desc>{doc.description}</desc> : null}
      {doc.background && doc.background !== 'none' ? (
        <rect
          x={minX}
          y={minY}
          width={width}
          height={height}
          fill={
            doc.background === 'paper' ? 'var(--paper)' : 'var(--pure-white)'
          }
        />
      ) : null}
      {uniqueKeys(doc.elements).map((key, position) => (
        <SvgNodeView key={key} node={doc.elements[position]} state={state} />
      ))}
    </svg>
  )
}
