import type { DailyMetricPoint } from '../../server/core/admin-dashboard'

export function deriveAvailableModelCount(
  catalogTotal: number,
  disabledCount: number,
): number {
  return Math.max(0, catalogTotal - disabledCount)
}

export function sumCreditsUsed(points: readonly DailyMetricPoint[]): number {
  return points.reduce((total, point) => total + point.creditsUsed, 0)
}
