import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AdminActivityChart } from '../../src/components/admin/AdminActivityChart'
import { getActivityPointX } from '../../src/lib/admin/activity-series'
import type { DailyMetricPoint } from '../../src/server/core/admin-dashboard'

const CHART_WIDTH = 720

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function thirtyDays(
  creditsFor: (day: number) => number,
  transactionsFor: (day: number) => number = (day) => day * 2,
): DailyMetricPoint[] {
  return Array.from({ length: 30 }, (_, index) => {
    const day = index + 1
    return {
      date: `2026-11-${String(day).padStart(2, '0')}`,
      label: `${day} Des`,
      creditsUsed: creditsFor(day),
      transactionsCount: transactionsFor(day),
    }
  })
}

function mockChartBounds() {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: CHART_WIDTH,
    bottom: 224,
    width: CHART_WIDTH,
    height: 224,
    toJSON: () => ({}),
  } as DOMRect)
}

describe('AdminActivityChart', () => {
  it('shows a compact zero-activity message without peak or average figures', () => {
    render(
      <AdminActivityChart
        data={thirtyDays(
          () => 0,
          () => 0,
        )}
      />,
    )

    expect(
      screen.getByTestId('admin-chart-zero-activity').textContent,
    ).toContain('Belum ada aktivitas')

    fireEvent.click(screen.getByTestId('admin-chart-metric-credits'))

    expect(
      screen.getByTestId('admin-chart-zero-activity').textContent,
    ).toContain('Belum ada penggunaan kredit')
    expect(screen.queryByTestId('admin-chart-peak')).toBeNull()
    expect(screen.queryByTestId('admin-chart-average')).toBeNull()
  })

  it('opens on the activity metric by default', () => {
    render(<AdminActivityChart data={thirtyDays((day) => day)} />)

    expect(
      screen
        .getByTestId('admin-chart-metric-transactions')
        .getAttribute('aria-pressed'),
    ).toBe('true')
    expect(
      screen
        .getByTestId('admin-chart-metric-credits')
        .getAttribute('aria-pressed'),
    ).toBe('false')
    expect(screen.getByText('Jumlah aktivitas')).toBeTruthy()
  })

  it('separates missing data from a period where nothing was used', () => {
    render(<AdminActivityChart data={[]} />)

    expect(screen.getByTestId('admin-chart-empty').textContent).toContain(
      'Belum ada data',
    )
    expect(screen.queryByTestId('admin-chart-zero-activity')).toBeNull()
  })

  it('totals only the days inside the selected range', () => {
    render(<AdminActivityChart data={thirtyDays((day) => day)} />)
    fireEvent.click(screen.getByTestId('admin-chart-metric-credits'))

    expect(screen.getByTestId('admin-chart-total').textContent).toBe('189')

    fireEvent.click(screen.getByTestId('admin-chart-filter-14d'))

    expect(screen.getByTestId('admin-chart-total').textContent).toBe('329')
  })

  it('shows the hovered day and its value for the active metric', () => {
    mockChartBounds()
    render(<AdminActivityChart data={thirtyDays((day) => day)} />)
    fireEvent.click(screen.getByTestId('admin-chart-metric-credits'))
    const chart = screen.getByRole('img', {
      name: 'Grafik aktivitas penggunaan',
    })

    fireEvent.pointerMove(chart, {
      clientX: getActivityPointX(2, 7, CHART_WIDTH),
      clientY: 80,
    })

    expect(screen.getByTestId('admin-chart-tooltip-label').textContent).toBe(
      '26 Des',
    )
    expect(screen.getByTestId('admin-chart-tooltip-value').textContent).toBe(
      '26',
    )

    fireEvent.click(screen.getByTestId('admin-chart-metric-transactions'))
    fireEvent.pointerMove(chart, {
      clientX: getActivityPointX(2, 7, CHART_WIDTH),
      clientY: 80,
    })

    expect(screen.getByTestId('admin-chart-tooltip-value').textContent).toBe(
      '52',
    )
  })

  it('removes the tooltip when the pointer leaves the plot', () => {
    mockChartBounds()
    render(<AdminActivityChart data={thirtyDays((day) => day)} />)
    const chart = screen.getByRole('img', {
      name: 'Grafik aktivitas penggunaan',
    })

    fireEvent.pointerMove(chart, {
      clientX: getActivityPointX(0, 7, CHART_WIDTH),
      clientY: 80,
    })
    fireEvent.pointerLeave(chart)

    expect(screen.queryByTestId('admin-chart-tooltip')).toBeNull()
  })
})
