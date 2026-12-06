import {
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { cn } from '@/lib/utils'
import {
  ACTIVITY_CHART_LAYOUT,
  type ActivityMetric,
  type ActivityRange,
  buildAxisScale,
  getActivityPointX,
  nearestPointIndex,
  readActivityValue,
  resolveLabelStep,
  resolveTooltipAlignment,
  sliceActivityRange,
  summarizeActivitySeries,
  type TooltipAlignment,
} from '../../lib/admin/activity-series'
import { formatAdminNumber } from '../../lib/admin/format'
import type { DailyMetricPoint } from '../../server/core/admin-dashboard'

interface AdminActivityChartProps {
  data: DailyMetricPoint[]
}

interface SegmentOption<T extends string> {
  value: T
  label: string
}

const DEFAULT_CHART_WIDTH = 720

const RANGE_OPTIONS: ReadonlyArray<SegmentOption<ActivityRange>> = [
  { value: '7d', label: '7 hari' },
  { value: '14d', label: '14 hari' },
  { value: '30d', label: '30 hari' },
]

const METRIC_OPTIONS: ReadonlyArray<SegmentOption<ActivityMetric>> = [
  { value: 'credits', label: 'Kredit' },
  { value: 'transactions', label: 'Aktivitas' },
]

const TOOLTIP_OFFSET_CLASS: Record<TooltipAlignment, string> = {
  start: '',
  center: '-translate-x-1/2',
  end: '-translate-x-full',
}

const TEXT_ANCHOR: Record<TooltipAlignment, 'start' | 'middle' | 'end'> = {
  start: 'start',
  center: 'middle',
  end: 'end',
}

const STATE_PANEL_CLASS =
  'flex h-40 items-center justify-center rounded-md border border-dashed border-admin-border px-4 text-center text-[13px] text-admin-muted'

function useChartWidth(): {
  containerRef: RefObject<HTMLElement | null>
  width: number
} {
  const containerRef = useRef<HTMLElement | null>(null)
  const [width, setWidth] = useState(DEFAULT_CHART_WIDTH)

  useEffect(() => {
    const element = containerRef.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const measured = Math.round(entry?.contentRect.width ?? 0)
      if (measured > 0) setWidth(measured)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return { containerRef, width }
}

function SegmentedControl<T extends string>({
  label,
  options,
  value,
  testIdPrefix,
  onChange,
}: {
  label: string
  options: ReadonlyArray<SegmentOption<T>>
  value: T
  testIdPrefix: string
  onChange: (next: T) => void
}) {
  return (
    <fieldset className="inline-flex rounded-md border border-admin-border p-0.5">
      <legend className="sr-only">{label}</legend>
      {options.map((option) => {
        const isActive = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={isActive}
            data-testid={`${testIdPrefix}-${option.value}`}
            onClick={() => onChange(option.value)}
            className={cn(
              'h-7 rounded px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent/35',
              isActive
                ? 'bg-admin-nav-active text-admin-text'
                : 'text-admin-muted hover:text-admin-text',
            )}
          >
            {option.label}
          </button>
        )
      })}
    </fieldset>
  )
}

export function AdminActivityChart({ data }: AdminActivityChartProps) {
  const [range, setRange] = useState<ActivityRange>('7d')
  const [metric, setMetric] = useState<ActivityMetric>('transactions')
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)
  const { containerRef, width: chartWidth } = useChartWidth()

  const points = useMemo(() => sliceActivityRange(data, range), [data, range])
  const summary = useMemo(
    () => summarizeActivitySeries(points, metric),
    [points, metric],
  )

  const rangeLabel =
    RANGE_OPTIONS.find((option) => option.value === range)?.label ?? ''
  const unit = metric === 'credits' ? 'kredit' : 'aktivitas'
  const title = metric === 'credits' ? 'Penggunaan kredit' : 'Jumlah aktivitas'

  let body: ReactNode
  if (summary.status === 'empty') {
    body = (
      <div data-testid="admin-chart-empty" className={STATE_PANEL_CLASS}>
        Belum ada data untuk ditampilkan.
      </div>
    )
  } else if (summary.status === 'zero') {
    body = (
      <div
        data-testid="admin-chart-zero-activity"
        className={STATE_PANEL_CLASS}
      >
        Belum ada {metric === 'credits' ? 'penggunaan kredit' : 'aktivitas'}{' '}
        dalam {rangeLabel} terakhir.
      </div>
    )
  } else {
    body = (
      <ActivityPlot
        points={points}
        metric={metric}
        unit={unit}
        rangeLabel={rangeLabel}
        peak={summary.peak}
        total={summary.total}
        average={summary.average}
        chartWidth={chartWidth}
        hoveredIndex={hoveredIndex}
        onHover={setHoveredIndex}
      />
    )
  }

  return (
    <section
      ref={containerRef}
      data-testid="admin-activity-chart"
      className="space-y-3"
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <h2 className="text-[15px] font-semibold text-admin-text">{title}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            label="Metrik grafik"
            options={METRIC_OPTIONS}
            value={metric}
            testIdPrefix="admin-chart-metric"
            onChange={(next) => {
              setMetric(next)
              setHoveredIndex(null)
            }}
          />
          <SegmentedControl
            label="Rentang grafik"
            options={RANGE_OPTIONS}
            value={range}
            testIdPrefix="admin-chart-filter"
            onChange={(next) => {
              setRange(next)
              setHoveredIndex(null)
            }}
          />
        </div>
      </div>
      {body}
    </section>
  )
}

interface ActivityPlotProps {
  points: DailyMetricPoint[]
  metric: ActivityMetric
  unit: string
  rangeLabel: string
  peak: { label: string; value: number }
  total: number
  average: number
  chartWidth: number
  hoveredIndex: number | null
  onHover: (index: number | null) => void
}

function ActivityPlot({
  points,
  metric,
  unit,
  rangeLabel,
  peak,
  total,
  average,
  chartWidth,
  hoveredIndex,
  onHover,
}: ActivityPlotProps) {
  const { height, padLeft, padRight, padTop, padBottom } = ACTIVITY_CHART_LAYOUT
  const plotWidth = chartWidth - padLeft - padRight
  const plotHeight = height - padTop - padBottom
  const baseline = padTop + plotHeight

  const values = points.map((entry) => readActivityValue(entry, metric))
  const xPositions = points.map((_, index) =>
    getActivityPointX(index, points.length, chartWidth),
  )
  const axis = buildAxisScale(peak.value)
  const toY = (value: number) => baseline - (value / axis.max) * plotHeight
  const linePath = xPositions
    .map((x, index) => {
      const y = toY(values[index] ?? 0)
      return `${index === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`
    })
    .join(' ')
  const peakIndex = values.indexOf(peak.value)
  const peakX = xPositions[peakIndex] ?? padLeft
  const peakY = toY(peak.value)
  const labelStep = resolveLabelStep(points.length, plotWidth)

  const hoveredPoint = hoveredIndex !== null ? points[hoveredIndex] : undefined
  const hoveredX = hoveredIndex !== null ? xPositions[hoveredIndex] : undefined
  const hoveredY =
    hoveredIndex !== null ? toY(values[hoveredIndex] ?? 0) : undefined
  const hoveredValue = hoveredIndex !== null ? (values[hoveredIndex] ?? 0) : 0

  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    if (bounds.width === 0) return
    const x = ((event.clientX - bounds.left) / bounds.width) * chartWidth
    if (x < padLeft || x > chartWidth - padRight) {
      onHover(null)
      return
    }
    const index = nearestPointIndex(xPositions, x)
    onHover(index === -1 ? null : index)
  }

  return (
    <>
      <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-[13px]">
        <div className="flex items-baseline gap-1.5">
          <dt className="text-admin-muted">Total {rangeLabel}</dt>
          <dd className="font-medium text-admin-text">
            <span data-testid="admin-chart-total" className="tabular-nums">
              {formatAdminNumber(total)}
            </span>{' '}
            <span className="font-normal text-admin-muted">{unit}</span>
          </dd>
        </div>
        <div className="flex items-baseline gap-1.5">
          <dt className="text-admin-muted">Rata-rata per hari</dt>
          <dd className="font-medium text-admin-text">
            <span data-testid="admin-chart-average" className="tabular-nums">
              {formatAdminNumber(average)}
            </span>
          </dd>
        </div>
        <div className="flex items-baseline gap-1.5">
          <dt className="text-admin-muted">Puncak</dt>
          <dd className="font-medium text-admin-text">
            <span data-testid="admin-chart-peak" className="tabular-nums">
              {formatAdminNumber(peak.value)} ({peak.label})
            </span>
          </dd>
        </div>
      </dl>

      <div className="relative w-full">
        {hoveredPoint !== undefined &&
        hoveredX !== undefined &&
        hoveredY !== undefined ? (
          <div
            data-testid="admin-chart-tooltip"
            className={cn(
              'pointer-events-none absolute z-10 min-w-28 rounded-md border border-admin-border bg-admin-surface px-2.5 py-1.5 text-[12px]',
              TOOLTIP_OFFSET_CLASS[
                resolveTooltipAlignment(hoveredX, chartWidth)
              ],
            )}
            style={{ left: hoveredX, top: padTop }}
          >
            <p
              data-testid="admin-chart-tooltip-label"
              className="text-admin-muted"
            >
              {hoveredPoint.label}
            </p>
            <p className="font-medium text-admin-text">
              <span
                data-testid="admin-chart-tooltip-value"
                className="tabular-nums"
              >
                {formatAdminNumber(hoveredValue)}
              </span>{' '}
              <span className="font-normal text-admin-muted">{unit}</span>
            </p>
          </div>
        ) : null}

        <svg
          viewBox={`0 0 ${chartWidth} ${height}`}
          width="100%"
          height={height}
          role="img"
          aria-label="Grafik aktivitas penggunaan"
          className="block select-none"
          onPointerMove={handlePointerMove}
          onPointerLeave={() => onHover(null)}
        >
          {axis.ticks.map((tick) => {
            const y = toY(tick)
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  x2={chartWidth - padRight}
                  y1={y}
                  y2={y}
                  strokeWidth={1}
                  className="stroke-admin-border"
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-admin-muted text-[11px] tabular-nums"
                >
                  {formatAdminNumber(tick)}
                </text>
              </g>
            )
          })}

          <path
            d={linePath}
            fill="none"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-admin-accent"
          />

          <text
            x={peakX}
            y={peakY - 8}
            textAnchor={TEXT_ANCHOR[resolveTooltipAlignment(peakX, chartWidth)]}
            className="fill-admin-text text-[11px] font-medium tabular-nums"
          >
            {formatAdminNumber(peak.value)}
          </text>

          {hoveredX !== undefined && hoveredY !== undefined ? (
            <g pointerEvents="none">
              <line
                x1={hoveredX}
                x2={hoveredX}
                y1={padTop}
                y2={baseline}
                strokeWidth={1}
                strokeDasharray="3 3"
                className="stroke-admin-muted"
              />
              <circle
                cx={hoveredX}
                cy={hoveredY}
                r={4}
                strokeWidth={2}
                className="fill-admin-accent stroke-admin-surface"
              />
            </g>
          ) : null}

          {points.map((entry, index) =>
            index % labelStep === 0 ? (
              <text
                key={entry.date}
                x={xPositions[index]}
                y={height - 8}
                textAnchor={
                  index === 0
                    ? 'start'
                    : index === points.length - 1
                      ? 'end'
                      : 'middle'
                }
                className="fill-admin-muted text-[11px]"
              >
                {entry.label}
              </text>
            ) : null,
          )}
        </svg>
      </div>

      <table className="sr-only">
        <caption>
          {metric === 'credits' ? 'Penggunaan kredit' : 'Jumlah aktivitas'}{' '}
          {rangeLabel} terakhir
        </caption>
        <thead>
          <tr>
            <th scope="col">Tanggal</th>
            <th scope="col">{unit}</th>
          </tr>
        </thead>
        <tbody>
          {points.map((entry, index) => (
            <tr key={entry.date}>
              <td>{entry.label}</td>
              <td>{formatAdminNumber(values[index] ?? 0)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
