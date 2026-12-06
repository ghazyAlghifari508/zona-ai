import type { DailyMetricPoint } from '../../server/core/admin-dashboard'

export type ActivityRange = '7d' | '14d' | '30d'
export type ActivityMetric = 'credits' | 'transactions'

export type ActivitySummary =
  | { status: 'empty' }
  | { status: 'zero'; total: 0 }
  | {
      status: 'data'
      total: number
      average: number
      peak: { label: string; value: number }
    }

export interface AxisScale {
  max: number
  ticks: number[]
}

export type TooltipAlignment = 'start' | 'center' | 'end'

export const ACTIVITY_CHART_LAYOUT = {
  height: 224,
  padLeft: 44,
  padRight: 12,
  padTop: 16,
  padBottom: 28,
  minLabelSpacing: 56,
  tooltipEdgeGutter: 96,
} as const

const ACTIVITY_RANGE_DAYS: Record<ActivityRange, number> = {
  '7d': 7,
  '14d': 14,
  '30d': 30,
}

const AXIS_INTERVALS = 4
const NICE_MULTIPLIERS = [1, 2, 5, 10]

export function sliceActivityRange(
  points: DailyMetricPoint[],
  range: ActivityRange,
): DailyMetricPoint[] {
  return points.slice(-ACTIVITY_RANGE_DAYS[range])
}

export function readActivityValue(
  point: DailyMetricPoint,
  metric: ActivityMetric,
): number {
  return metric === 'credits' ? point.creditsUsed : point.transactionsCount
}

export function summarizeActivitySeries(
  points: DailyMetricPoint[],
  metric: ActivityMetric,
): ActivitySummary {
  if (points.length === 0) return { status: 'empty' }

  let total = 0
  let peak: { label: string; value: number } | null = null
  for (const entry of points) {
    const value = readActivityValue(entry, metric)
    total += value
    if (peak === null || value > peak.value) {
      peak = { label: entry.label, value }
    }
  }

  if (total === 0 || peak === null) return { status: 'zero', total: 0 }

  return {
    status: 'data',
    total,
    average: Math.round(total / points.length),
    peak,
  }
}

function pickNiceStep(rawStep: number): number {
  let magnitude = 1
  while (magnitude * 10 <= rawStep) magnitude *= 10
  const multiplier =
    NICE_MULTIPLIERS.find((candidate) => candidate * magnitude >= rawStep) ??
    NICE_MULTIPLIERS[NICE_MULTIPLIERS.length - 1] ??
    10
  return multiplier * magnitude
}

export function buildAxisScale(maxValue: number): AxisScale {
  if (maxValue <= 0) return { max: 1, ticks: [0, 1] }

  const step = pickNiceStep(maxValue / AXIS_INTERVALS)
  const max = Math.ceil(maxValue / step) * step
  const ticks: number[] = []
  for (let tick = 0; tick <= max; tick += step) ticks.push(tick)
  return { max, ticks }
}

export function getActivityPointX(
  index: number,
  pointCount: number,
  chartWidth: number,
): number {
  const { padLeft, padRight } = ACTIVITY_CHART_LAYOUT
  const plotWidth = chartWidth - padLeft - padRight
  if (pointCount <= 1) return padLeft + plotWidth / 2
  return padLeft + (index * plotWidth) / (pointCount - 1)
}

export function nearestPointIndex(
  positions: readonly number[],
  target: number,
): number {
  let bestIndex = -1
  let bestDistance = Number.POSITIVE_INFINITY
  positions.forEach((position, index) => {
    const distance = Math.abs(position - target)
    if (distance < bestDistance) {
      bestDistance = distance
      bestIndex = index
    }
  })
  return bestIndex
}

export function resolveTooltipAlignment(
  x: number,
  chartWidth: number,
): TooltipAlignment {
  const gutter = ACTIVITY_CHART_LAYOUT.tooltipEdgeGutter
  if (x < gutter) return 'start'
  if (x > chartWidth - gutter) return 'end'
  return 'center'
}

export function resolveLabelStep(
  pointCount: number,
  plotWidth: number,
): number {
  if (pointCount <= 1) return 1
  const spacing = plotWidth / (pointCount - 1)
  return Math.max(1, Math.ceil(ACTIVITY_CHART_LAYOUT.minLabelSpacing / spacing))
}
