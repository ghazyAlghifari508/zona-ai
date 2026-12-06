import { describe, expect, it } from 'vitest'
import {
  buildAxisScale,
  nearestPointIndex,
  resolveLabelStep,
  resolveTooltipAlignment,
  sliceActivityRange,
  summarizeActivitySeries,
} from '../../src/lib/admin/activity-series'
import type { DailyMetricPoint } from '../../src/server/core/admin-dashboard'

function point(
  label: string,
  creditsUsed: number,
  transactionsCount = 0,
): DailyMetricPoint {
  return { date: label, label, creditsUsed, transactionsCount }
}

describe('sliceActivityRange', () => {
  it('keeps the most recent days for each selectable range', () => {
    const series = Array.from({ length: 30 }, (_, index) =>
      point(`hari ${index + 1}`, index + 1),
    )

    expect(sliceActivityRange(series, '7d')).toHaveLength(7)
    expect(sliceActivityRange(series, '14d')).toHaveLength(14)
    expect(sliceActivityRange(series, '30d')).toHaveLength(30)
    expect(sliceActivityRange(series, '7d')[6]?.label).toBe('hari 30')
  })
})

describe('summarizeActivitySeries', () => {
  it('reports an empty status when no points are provided', () => {
    expect(summarizeActivitySeries([], 'credits')).toEqual({ status: 'empty' })
  })

  it('reports zero activity without a peak when every value is zero', () => {
    const series = [point('1 Des', 0), point('2 Des', 0)]

    expect(summarizeActivitySeries(series, 'credits')).toEqual({
      status: 'zero',
      total: 0,
    })
  })

  it('summarizes the total, the rounded daily average, and the earliest peak day', () => {
    const series = [
      point('1 Des', 0),
      point('2 Des', 30),
      point('3 Des', 30),
      point('4 Des', 10),
    ]

    expect(summarizeActivitySeries(series, 'credits')).toEqual({
      status: 'data',
      total: 70,
      average: 18,
      peak: { label: '2 Des', value: 30 },
    })
  })

  it('reads transaction counts when the activity metric is selected', () => {
    const series = [point('1 Des', 5, 1), point('2 Des', 0, 9)]

    expect(summarizeActivitySeries(series, 'transactions')).toEqual({
      status: 'data',
      total: 10,
      average: 5,
      peak: { label: '2 Des', value: 9 },
    })
  })
})

describe('buildAxisScale', () => {
  it('rounds the top tick up to a readable step', () => {
    expect(buildAxisScale(37)).toEqual({ max: 40, ticks: [0, 10, 20, 30, 40] })
  })

  it('keeps small ranges on whole-number ticks', () => {
    expect(buildAxisScale(3)).toEqual({ max: 3, ticks: [0, 1, 2, 3] })
  })

  it('falls back to a one-unit scale when nothing was used', () => {
    expect(buildAxisScale(0)).toEqual({ max: 1, ticks: [0, 1] })
  })
})

describe('nearestPointIndex', () => {
  it('returns the index of the closest point position', () => {
    expect(nearestPointIndex([44, 150, 256], 170)).toBe(1)
    expect(nearestPointIndex([44, 150, 256], 240)).toBe(2)
  })

  it('returns -1 when there are no points to hover', () => {
    expect(nearestPointIndex([], 10)).toBe(-1)
  })
})

describe('resolveTooltipAlignment', () => {
  it('keeps the tooltip inside the chart at both edges', () => {
    expect(resolveTooltipAlignment(20, 720)).toBe('start')
    expect(resolveTooltipAlignment(360, 720)).toBe('center')
    expect(resolveTooltipAlignment(700, 720)).toBe('end')
  })
})

describe('resolveLabelStep', () => {
  it('labels every day when the plot has room', () => {
    expect(resolveLabelStep(7, 664)).toBe(1)
  })

  it('thins date labels on narrow plots so they never collide', () => {
    expect(resolveLabelStep(7, 300)).toBe(2)
    expect(resolveLabelStep(30, 664)).toBe(3)
  })
})
