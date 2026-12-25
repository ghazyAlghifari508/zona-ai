import { formatCalcNumber } from './calc'
import type { GenerativeUiChartColor, GenerativeUiNumberFormat } from './schema'

export const CHART_COLOR_VAR: Record<GenerativeUiChartColor, string> = {
  blue: 'var(--notion-blue)',
  coral: 'var(--coral)',
  marigold: 'var(--marigold)',
  sky: 'var(--sky-wash)',
  success: 'var(--success)',
  warning: 'var(--warning-strong)',
  neutral: 'var(--stone)',
}

const DEFAULT_PALETTE: GenerativeUiChartColor[] = [
  'blue',
  'coral',
  'marigold',
  'sky',
  'success',
  'neutral',
]

export function resolveChartColor(
  color: GenerativeUiChartColor | undefined,
  index: number,
): string {
  const key = color ?? DEFAULT_PALETTE[index % DEFAULT_PALETTE.length] ?? 'blue'
  return CHART_COLOR_VAR[key]
}

export function formatChartValue(
  value: number,
  format?: GenerativeUiNumberFormat,
  unit?: string,
): string {
  if (!Number.isFinite(value)) return '—'
  let text: string
  if (format === 'currency') {
    text = formatCalcNumber(value, { style: 'currency', currency: 'IDR' })
  } else if (format === 'percent') {
    text = `${formatCalcNumber(value, { style: 'number' })}%`
  } else if (format === 'compact') {
    text = new Intl.NumberFormat('id-ID', {
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(value)
  } else {
    text = formatCalcNumber(value, { style: 'number' })
  }
  return unit && unit.trim().length > 0 ? `${text} ${unit}` : text
}

export type ChartAxisScale = {
  min: number
  max: number
  ticks: number[]
}

export function computeChartScale(
  values: readonly (number | null)[],
  includeZero: boolean,
): ChartAxisScale {
  const numbers = values.filter(
    (value): value is number => value !== null && Number.isFinite(value),
  )
  if (numbers.length === 0) {
    return { min: 0, max: 1, ticks: [0, 0.25, 0.5, 0.75, 1] }
  }
  let min = Math.min(...numbers)
  let max = Math.max(...numbers)
  if (includeZero) {
    min = Math.min(min, 0)
    max = Math.max(max, 0)
  }
  if (min === max) {
    if (max === 0) {
      max = 1
    } else if (max > 0) {
      min = 0
    } else {
      max = 0
    }
  }
  const range = max - min
  const rawStep = range / 4
  const magnitude = 10 ** Math.floor(Math.log10(rawStep))
  const normalized = rawStep / magnitude
  const factor =
    normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10
  const step = factor * magnitude
  const niceMin = Math.floor(min / step) * step
  const niceMax = Math.ceil(max / step) * step
  const count = Math.round((niceMax - niceMin) / step)
  const ticks: number[] = []
  for (let index = 0; index <= count; index++) {
    ticks.push(Number((niceMin + index * step).toFixed(10)))
  }
  return { min: niceMin, max: niceMax, ticks }
}

export type ChartSegmentPoint = {
  index: number
  value: number
}

export function buildChartSegments(
  values: readonly (number | null)[],
): ChartSegmentPoint[][] {
  const segments: ChartSegmentPoint[][] = []
  let current: ChartSegmentPoint[] = []
  for (let index = 0; index < values.length; index++) {
    const value = values[index]
    if (value === null || value === undefined || !Number.isFinite(value)) {
      if (current.length > 0) {
        segments.push(current)
        current = []
      }
      continue
    }
    current.push({ index, value })
  }
  if (current.length > 0) segments.push(current)
  return segments
}

export function resolveChartLabelStep(
  count: number,
  plotWidth: number,
  minSpacing = 44,
): number {
  if (count <= 1) return 1
  const maxLabels = Math.max(1, Math.floor(plotWidth / minSpacing))
  return Math.max(1, Math.ceil(count / maxLabels))
}

export type ChartPieSliceInput = {
  label: string
  value: number
  color?: GenerativeUiChartColor
}

export type ChartPieArc = {
  label: string
  value: number
  percent: number
  path: string
  color: string
}

export function buildPieArcs(
  slices: readonly ChartPieSliceInput[],
  outer: number,
  inner: number,
): ChartPieArc[] {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0)
  if (total <= 0) return []
  const center = outer
  const point = (radius: number, angle: number) =>
    `${(center + radius * Math.cos(angle)).toFixed(2)} ${(
      center + radius * Math.sin(angle)
    ).toFixed(2)}`
  let start = -Math.PI / 2
  return slices.map((slice, index) => {
    const fraction = slice.value / total
    const end = start + fraction * Math.PI * 2
    const color = resolveChartColor(slice.color, index)
    let path: string
    if (fraction >= 0.9999) {
      const outerStart = point(outer, start)
      const outerMid = point(outer, start + Math.PI)
      if (inner > 0) {
        const innerStart = point(inner, start)
        const innerMid = point(inner, start + Math.PI)
        path = [
          `M ${outerStart}`,
          `A ${outer} ${outer} 0 1 1 ${outerMid}`,
          `A ${outer} ${outer} 0 1 1 ${outerStart}`,
          'Z',
          `M ${innerStart}`,
          `A ${inner} ${inner} 0 1 0 ${innerMid}`,
          `A ${inner} ${inner} 0 1 0 ${innerStart}`,
          'Z',
        ].join(' ')
      } else {
        path = [
          `M ${outerStart}`,
          `A ${outer} ${outer} 0 1 1 ${outerMid}`,
          `A ${outer} ${outer} 0 1 1 ${outerStart}`,
          'Z',
        ].join(' ')
      }
    } else {
      const largeArc = fraction > 0.5 ? 1 : 0
      const outerStart = point(outer, start)
      const outerEnd = point(outer, end)
      path =
        inner > 0
          ? `M ${outerStart} A ${outer} ${outer} 0 ${largeArc} 1 ${outerEnd} L ${point(inner, end)} A ${inner} ${inner} 0 ${largeArc} 0 ${point(inner, start)} Z`
          : `M ${center} ${center} L ${outerStart} A ${outer} ${outer} 0 ${largeArc} 1 ${outerEnd} Z`
    }
    const arc = {
      label: slice.label,
      value: slice.value,
      percent: fraction * 100,
      path,
      color,
    }
    start = end
    return arc
  })
}
