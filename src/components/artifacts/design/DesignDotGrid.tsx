import { useId } from 'react'
import {
  type CanvasGridViewport,
  computeAdaptiveGridMetrics,
} from '@/lib/design/adaptive-grid'

export function DesignDotGrid({
  viewport,
}: {
  viewport: CanvasGridViewport | null | undefined
}) {
  const rawId = useId()
  const patternId = `design-dot-grid-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`
  const metrics = computeAdaptiveGridMetrics(viewport)
  const tile = metrics.majorScreenSpacing
  const majorRadius = metrics.majorDotDiameter / 2
  const minorRadius = metrics.dotDiameter / 2
  const primary = tile / 4
  const secondary = (tile * 3) / 4

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      data-testid="design-dot-grid"
      data-grid-level={metrics.level}
      className="pointer-events-none absolute inset-0 h-full w-full"
    >
      <defs>
        <pattern
          id={patternId}
          x={metrics.offsetX}
          y={metrics.offsetY}
          width={tile}
          height={tile}
          patternUnits="userSpaceOnUse"
        >
          <circle
            cx={primary}
            cy={primary}
            r={majorRadius}
            fill="var(--ink)"
            fillOpacity={0.14}
          />
          <circle
            cx={secondary}
            cy={primary}
            r={minorRadius}
            fill="var(--ink)"
            fillOpacity={0.14 * metrics.minorOpacity}
          />
          <circle
            cx={primary}
            cy={secondary}
            r={minorRadius}
            fill="var(--ink)"
            fillOpacity={0.14 * metrics.minorOpacity}
          />
          <circle
            cx={secondary}
            cy={secondary}
            r={minorRadius}
            fill="var(--ink)"
            fillOpacity={0.14 * metrics.minorOpacity}
          />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${patternId})`} />
    </svg>
  )
}
