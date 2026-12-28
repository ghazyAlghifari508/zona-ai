import { useMemo } from 'react'
import {
  DIAGRAM_TONE,
  layoutDiagram,
  type PositionedDiagramNode,
  wrapDiagramLabel,
} from '@/lib/generative-ui/diagram'
import type {
  DiagramNode,
  DiagramProps,
} from '@/lib/generative-ui/visual-schema'
import { usePresentation } from '../presentation-context'

function NodeLabel({
  node,
  x,
  y,
  width,
  compact,
}: {
  node: DiagramNode
  x: number
  y: number
  width: number
  compact?: boolean
}) {
  const maxChars = compact ? 12 : Math.max(10, Math.floor(width / 7))
  const lines = wrapDiagramLabel(node.label, maxChars)
  const lineHeight = 14
  const startY = y - ((lines.length - 1) * lineHeight) / 2
  const tone = DIAGRAM_TONE[node.tone ?? 'neutral']
  return (
    <>
      {lines.map((line, index) => (
        <text
          key={line}
          x={x}
          y={startY + index * lineHeight + (compact ? 4 : 0)}
          textAnchor="middle"
          fontSize={compact ? 11 : 12}
          fontWeight={500}
          fill={tone.text}
        >
          {line}
        </text>
      ))}
      {node.detail && !compact ? (
        <text
          x={x}
          y={startY + lines.length * lineHeight + 4}
          textAnchor="middle"
          fontSize={9}
          fill="var(--stone)"
        >
          {node.detail.slice(0, 30)}
        </text>
      ) : null}
    </>
  )
}

function DiagramNodeShape({
  entry,
  diagramType,
}: {
  entry: PositionedDiagramNode
  diagramType: DiagramProps['type']
}) {
  const { node, x, y, width, height } = entry
  const tone = DIAGRAM_TONE[node.tone ?? 'neutral']
  const cx = x + width / 2
  const cy = y + height / 2
  const shape =
    node.shape ??
    (diagramType === 'er'
      ? 'entity'
      : diagramType === 'sequence'
        ? 'box'
        : 'box')

  if (shape === 'diamond') {
    return (
      <>
        <polygon
          points={`${cx},${y} ${x + width},${cy} ${cx},${y + height} ${x},${cy}`}
          fill={tone.fill}
          stroke={tone.stroke}
          strokeWidth={1.5}
        />
        <NodeLabel node={node} x={cx} y={cy} width={width} compact />
      </>
    )
  }
  if (shape === 'circle') {
    return (
      <>
        <circle
          cx={cx}
          cy={cy}
          r={Math.min(width, height) / 2}
          fill={tone.fill}
          stroke={tone.stroke}
          strokeWidth={1.5}
        />
        <NodeLabel node={node} x={cx} y={cy} width={width} compact />
      </>
    )
  }
  if (shape === 'cylinder') {
    return (
      <>
        <rect
          x={x}
          y={y + 8}
          width={width}
          height={height - 8}
          fill={tone.fill}
          stroke={tone.stroke}
          strokeWidth={1.5}
        />
        <ellipse
          cx={cx}
          cy={y + 8}
          rx={width / 2}
          ry={8}
          fill={tone.fill}
          stroke={tone.stroke}
          strokeWidth={1.5}
        />
        <NodeLabel node={node} x={cx} y={cy + 4} width={width} />
      </>
    )
  }
  if (shape === 'entity' && node.fields) {
    const headerHeight = 30
    return (
      <>
        <rect
          x={x}
          y={y}
          width={width}
          height={height}
          rx={6}
          fill="var(--pure-white)"
          stroke={tone.stroke}
          strokeWidth={1.5}
        />
        <rect
          x={x}
          y={y}
          width={width}
          height={headerHeight}
          rx={6}
          fill={tone.fill}
          stroke={tone.stroke}
          strokeWidth={1.5}
        />
        <text
          x={cx}
          y={y + 20}
          textAnchor="middle"
          fontSize={12}
          fontWeight={600}
          fill="var(--ink)"
        >
          {node.label.slice(0, 26)}
        </text>
        {node.fields.map((field, index) => (
          <text
            key={field}
            x={x + 10}
            y={y + headerHeight + 18 + index * 20}
            fontSize={10}
            fill="var(--ink)"
          >
            {field.slice(0, 30)}
          </text>
        ))}
      </>
    )
  }
  const radius = shape === 'pill' ? height / 2 : 8
  return (
    <>
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={radius}
        fill={tone.fill}
        stroke={tone.stroke}
        strokeWidth={1.5}
      />
      <NodeLabel node={node} x={cx} y={cy} width={width} />
    </>
  )
}

export function DiagramView({
  diagram,
  namespace,
  title,
}: {
  diagram: DiagramProps
  namespace: string
  title?: string
}) {
  const layout = useMemo(() => layoutDiagram(diagram), [diagram])
  const { expanded } = usePresentation()
  const markerId = `${namespace}-arrow`
  const label = title ?? `Diagram ${diagram.type}`
  return (
    <figure className="m-0 flex min-w-0 flex-col gap-2">
      {title && !expanded ? (
        <figcaption className="text-[13px] font-medium leading-snug text-ink">
          {title}
        </figcaption>
      ) : null}
      <div className="min-w-0 overflow-x-auto">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          role="img"
          aria-label={label}
          className="mx-auto h-auto w-full"
          style={{
            minWidth: Math.min(layout.width, 520),
            // Never stretched beyond its own geometry in the expanded viewer.
            maxWidth: expanded ? layout.width : undefined,
          }}
        >
          <defs>
            <marker
              id={markerId}
              viewBox="0 0 10 10"
              refX={9}
              refY={5}
              markerWidth={7}
              markerHeight={7}
              orient="auto-start-reverse"
            >
              <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--stone)" />
            </marker>
          </defs>
          {diagram.type === 'sequence'
            ? layout.nodes.map((entry) => (
                <line
                  key={`life-${entry.node.id}`}
                  x1={entry.x + entry.width / 2}
                  x2={entry.x + entry.width / 2}
                  y1={entry.y + entry.height}
                  y2={layout.height - 10}
                  stroke="var(--hairline-strong)"
                  strokeWidth={1}
                  strokeDasharray="4 4"
                />
              ))
            : null}
          {layout.edges.map((routed) => (
            <g
              key={`${routed.edge.from}-${routed.edge.to}-${routed.edge.label ?? routed.path}`}
            >
              <path
                d={routed.path}
                fill="none"
                stroke="var(--stone)"
                strokeWidth={1.5}
                strokeDasharray={routed.dashed ? '5 4' : undefined}
                markerEnd={routed.arrowEnd ? `url(#${markerId})` : undefined}
                markerStart={
                  routed.arrowStart ? `url(#${markerId})` : undefined
                }
              />
              {routed.edge.label ? (
                <text
                  x={routed.labelX}
                  y={routed.labelY}
                  textAnchor="middle"
                  fontSize={10}
                  fill="var(--stone)"
                >
                  {routed.edge.label.slice(0, 36)}
                </text>
              ) : null}
            </g>
          ))}
          {layout.nodes.map((entry) => (
            <DiagramNodeShape
              key={entry.node.id}
              entry={entry}
              diagramType={diagram.type}
            />
          ))}
        </svg>
      </div>
      {diagram.caption ? (
        <p className="text-[12px] leading-snug text-stone">{diagram.caption}</p>
      ) : null}
    </figure>
  )
}
