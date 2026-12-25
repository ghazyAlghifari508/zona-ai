import {
  type PointerEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  buildChartSegments,
  buildPieArcs,
  computeChartScale,
  formatChartValue,
  resolveChartColor,
  resolveChartLabelStep,
} from '@/lib/generative-ui/chart'
import type {
  GenerativeUiChartCartesianProps,
  GenerativeUiChartPieProps,
  GenerativeUiChartProps,
  GenerativeUiChartScatterProps,
  GenerativeUiNumberFormat,
} from '@/lib/generative-ui/schema'

const DEFAULT_CHART_WIDTH = 520
const PIE_SIZE = 176

function useContainerWidth(): {
  containerRef: RefObject<HTMLDivElement | null>
  width: number
} {
  const containerRef = useRef<HTMLDivElement | null>(null)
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

function truncateLabel(label: string, maxChars: number): string {
  if (label.length <= maxChars) return label
  return `${label.slice(0, Math.max(maxChars - 1, 1))}…`
}

type TooltipRow = { name: string; value: string; color: string }

function ChartTooltip({
  title,
  rows,
  left,
  top,
}: {
  title: string
  rows: TooltipRow[]
  left?: number
  top?: number
}) {
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-10 min-w-28 max-w-56 rounded-md border border-hairline bg-pure-white px-2.5 py-1.5 text-[12px] leading-snug shadow-none"
      style={
        left === undefined
          ? { left: '50%', top: top ?? 0, transform: 'translateX(-50%)' }
          : { left, top: top ?? 0, transform: 'translateX(-50%)' }
      }
    >
      <p className="font-medium text-ink">{title}</p>
      {rows.map((row) => (
        <p key={row.name} className="flex items-center gap-1.5 text-stone">
          <span
            aria-hidden="true"
            className="inline-block h-2 w-2 shrink-0 rounded-[2px]"
            style={{ background: row.color }}
          />
          <span className="text-stone">{row.name}</span>
          <span className="ml-auto pl-2 tabular-nums text-ink">
            {row.value}
          </span>
        </p>
      ))}
    </div>
  )
}

function ChartLegend({ items }: { items: { name: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-stone">
      {items.map((item) => (
        <li key={item.name} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="inline-block h-2.5 w-2.5 shrink-0 rounded-[2px]"
            style={{ background: item.color }}
          />
          {item.name}
        </li>
      ))}
    </ul>
  )
}

function ChartFrame({
  title,
  caption,
  ariaLabel,
  children,
  table,
}: {
  title?: string
  caption?: string
  ariaLabel: string
  children: ReactNode
  table: ReactNode
}) {
  return (
    <figure className="m-0 flex min-w-0 flex-col gap-2">
      {title ? (
        <figcaption className="text-[13px] font-medium leading-snug text-ink">
          {title}
        </figcaption>
      ) : null}
      <div
        role="img"
        aria-label={ariaLabel}
        className="relative min-w-0 w-full"
      >
        {children}
      </div>
      {caption ? (
        <p className="text-[12px] leading-snug text-stone">{caption}</p>
      ) : null}
      <div className="sr-only">{table}</div>
    </figure>
  )
}

function ChartDataTable({
  columns,
  rows,
}: {
  columns: string[]
  rows: (string | number)[][]
}) {
  return (
    <table>
      <thead>
        <tr>
          {columns.map((column) => (
            <th key={column} scope="col">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.join('|')}>
            {row.map((cell) => (
              <td key={String(cell)}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function CartesianChart({
  props,
  width,
}: {
  props: GenerativeUiChartCartesianProps
  width: number
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const height = props.height ?? 200
  const isHorizontal = props.kind === 'hbar'
  const includeZero = props.kind !== 'line'
  const format = props.numberFormat
  const unit = props.unit
  const seriesColors = props.series.map((series, index) =>
    resolveChartColor(series.color, index),
  )
  const allValues = props.series.flatMap((series) => series.values)
  const scale = useMemo(
    () => computeChartScale(allValues, includeZero),
    [allValues, includeZero],
  )
  const tickLabels = scale.ticks.map((tick) => formatChartValue(tick, format))
  const maxTickLength = Math.max(...tickLabels.map((label) => label.length), 3)

  const padLeft = isHorizontal
    ? Math.min(112, Math.max(64, maxTickLength * 6 + 18))
    : Math.min(96, Math.max(36, maxTickLength * 6 + 12))
  const padRight = 12
  const padTop = props.yLabel ? 20 : 10
  const padBottom = props.xLabel ? 38 : 26
  const plotWidth = Math.max(width - padLeft - padRight, 60)
  const plotHeight = Math.max(height - padTop - padBottom, 40)

  const scaleRange = scale.max - scale.min || 1

  if (isHorizontal) {
    const toX = (value: number) =>
      padLeft + ((value - scale.min) / scaleRange) * plotWidth
    const band = plotHeight / props.categories.length
    const barHeight = Math.max((band * 0.68) / props.series.length, 2)
    const zeroX = toX(0)
    const activeCategory =
      activeIndex !== null ? props.categories[activeIndex] : undefined
    const tooltipRows: TooltipRow[] =
      activeIndex === null
        ? []
        : props.series.map((series, seriesIndex) => {
            const value = series.values[activeIndex] ?? null
            return {
              name: series.name,
              value:
                value === null ? '—' : formatChartValue(value, format, unit),
              color: seriesColors[seriesIndex] ?? 'var(--notion-blue)',
            }
          })
    const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
      const bounds = event.currentTarget.getBoundingClientRect()
      if (bounds.width === 0 || bounds.height === 0) return
      const y = ((event.clientY - bounds.top) / bounds.height) * height
      if (y < padTop || y > padTop + plotHeight) {
        setActiveIndex(null)
        return
      }
      const index = Math.min(
        props.categories.length - 1,
        Math.max(0, Math.floor((y - padTop) / band)),
      )
      setActiveIndex(index)
    }
    return (
      <>
        <svg
          aria-hidden="true"
          width="100%"
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setActiveIndex(null)}
        >
          {scale.ticks.map((tick, index) => {
            const x = toX(tick)
            return (
              <g key={tick}>
                <line
                  x1={x}
                  x2={x}
                  y1={padTop}
                  y2={padTop + plotHeight}
                  stroke="var(--hairline)"
                  strokeWidth={1}
                />
                <text
                  x={x}
                  y={padTop + plotHeight + 14}
                  textAnchor="middle"
                  fontSize={10}
                  fill="var(--stone)"
                >
                  {tickLabels[index]}
                </text>
              </g>
            )
          })}
          {props.categories.map((category, categoryIndex) => {
            const y = padTop + band * categoryIndex + band / 2
            return (
              <text
                key={category}
                x={padLeft - 6}
                y={y + 3}
                textAnchor="end"
                fontSize={10}
                fill="var(--stone)"
              >
                {truncateLabel(category, Math.floor((padLeft - 8) / 6))}
              </text>
            )
          })}
          {props.series.map((series, seriesIndex) => {
            const color = seriesColors[seriesIndex] ?? 'var(--notion-blue)'
            return (
              <g key={series.name}>
                {series.values.map((value, categoryIndex) => {
                  if (value === null) return null
                  const y =
                    padTop +
                    band * categoryIndex +
                    (band - barHeight * props.series.length) / 2 +
                    seriesIndex * barHeight
                  const x = Math.min(toX(value), zeroX)
                  const barWidth = Math.max(Math.abs(toX(value) - zeroX), 1)
                  return (
                    <rect
                      key={`${series.name}:${props.categories[categoryIndex]}`}
                      x={x}
                      y={y}
                      width={barWidth}
                      height={Math.max(barHeight - 1, 1)}
                      rx={1.5}
                      fill={color}
                    />
                  )
                })}
              </g>
            )
          })}
          <line
            x1={zeroX}
            x2={zeroX}
            y1={padTop}
            y2={padTop + plotHeight}
            stroke="var(--hairline-strong)"
            strokeWidth={1}
          />
          {props.xLabel ? (
            <text
              x={padLeft + plotWidth / 2}
              y={height - 6}
              textAnchor="middle"
              fontSize={10}
              fill="var(--stone)"
            >
              {props.xLabel}
            </text>
          ) : null}
          {props.yLabel ? (
            <text
              x={padLeft}
              y={padTop - 8}
              textAnchor="start"
              fontSize={10}
              fill="var(--stone)"
            >
              {props.yLabel}
            </text>
          ) : null}
        </svg>
        {activeCategory !== undefined ? (
          <ChartTooltip
            title={activeCategory}
            rows={tooltipRows}
            left={Math.min(Math.max(padLeft + plotWidth / 2, 72), width - 72)}
            top={4}
          />
        ) : null}
      </>
    )
  }

  const toY = (value: number) =>
    padTop + plotHeight - ((value - scale.min) / scaleRange) * plotHeight
  const band = plotWidth / props.categories.length
  const xCenter = (index: number) => padLeft + band * (index + 0.5)
  const baselineY = toY(0)
  const labelStep = resolveChartLabelStep(
    props.categories.length,
    plotWidth,
    Math.max(36, 6 * 6),
  )
  const activeCategory =
    activeIndex !== null ? props.categories[activeIndex] : undefined
  const tooltipRows: TooltipRow[] =
    activeIndex === null
      ? []
      : props.series.map((series, seriesIndex) => {
          const value = series.values[activeIndex] ?? null
          return {
            name: series.name,
            value: value === null ? '—' : formatChartValue(value, format, unit),
            color: seriesColors[seriesIndex] ?? 'var(--notion-blue)',
          }
        })
  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect()
    if (bounds.width === 0 || bounds.height === 0) return
    const x = ((event.clientX - bounds.left) / bounds.width) * width
    if (x < padLeft || x > padLeft + plotWidth) {
      setActiveIndex(null)
      return
    }
    const index = Math.min(
      props.categories.length - 1,
      Math.max(0, Math.floor((x - padLeft) / band)),
    )
    setActiveIndex(index)
  }

  const barWidth = Math.max((band * 0.66) / props.series.length, 2)

  return (
    <>
      <svg
        aria-hidden="true"
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setActiveIndex(null)}
      >
        {scale.ticks.map((tick, index) => {
          const y = toY(tick)
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                x2={padLeft + plotWidth}
                y1={y}
                y2={y}
                stroke="var(--hairline)"
                strokeWidth={1}
              />
              <text
                x={padLeft - 6}
                y={y + 3}
                textAnchor="end"
                fontSize={10}
                fill="var(--stone)"
              >
                {tickLabels[index]}
              </text>
            </g>
          )
        })}
        {props.categories.map((category, index) => {
          if (index % labelStep !== 0) return null
          return (
            <text
              key={category}
              x={xCenter(index)}
              y={padTop + plotHeight + 14}
              textAnchor="middle"
              fontSize={10}
              fill="var(--stone)"
            >
              {truncateLabel(
                category,
                Math.max(4, Math.floor((band * labelStep) / 6)),
              )}
            </text>
          )
        })}
        {props.kind === 'bar'
          ? props.series.map((series, seriesIndex) => {
              const color = seriesColors[seriesIndex] ?? 'var(--notion-blue)'
              return (
                <g key={series.name}>
                  {series.values.map((value, index) => {
                    if (value === null) return null
                    const y = Math.min(toY(value), baselineY)
                    const barHeight = Math.max(
                      Math.abs(toY(value) - baselineY),
                      1,
                    )
                    const x =
                      xCenter(index) -
                      (barWidth * props.series.length) / 2 +
                      seriesIndex * barWidth
                    return (
                      <rect
                        key={`${series.name}:${props.categories[index]}`}
                        x={x}
                        y={y}
                        width={Math.max(barWidth - 1, 1)}
                        height={barHeight}
                        rx={1.5}
                        fill={color}
                      />
                    )
                  })}
                </g>
              )
            })
          : props.series.map((series, seriesIndex) => {
              const color = seriesColors[seriesIndex] ?? 'var(--notion-blue)'
              const segments = buildChartSegments(series.values)
              return (
                <g key={series.name}>
                  {props.kind === 'area'
                    ? segments.map((segment) => {
                        if (segment.length < 2) return null
                        const first = segment[0]
                        const last = segment[segment.length - 1]
                        if (!first || !last) return null
                        const linePath = segment
                          .map(
                            (point, pointIndex) =>
                              `${pointIndex === 0 ? 'M' : 'L'} ${xCenter(point.index).toFixed(1)} ${toY(point.value).toFixed(1)}`,
                          )
                          .join(' ')
                        const areaPath = `${linePath} L ${xCenter(last.index).toFixed(1)} ${baselineY.toFixed(1)} L ${xCenter(first.index).toFixed(1)} ${baselineY.toFixed(1)} Z`
                        return (
                          <path
                            key={`${first.index}-${last.index}`}
                            d={areaPath}
                            fill={color}
                            fillOpacity={0.14}
                            stroke="none"
                          />
                        )
                      })
                    : null}
                  {segments.map((segment) => {
                    const first = segment[0]
                    const last = segment[segment.length - 1]
                    if (!first || !last) return null
                    if (segment.length === 1) {
                      return (
                        <circle
                          key={`${first.index}-dot`}
                          cx={xCenter(first.index)}
                          cy={toY(first.value)}
                          r={2.5}
                          fill={color}
                        />
                      )
                    }
                    const linePath = segment
                      .map(
                        (point, pointIndex) =>
                          `${pointIndex === 0 ? 'M' : 'L'} ${xCenter(point.index).toFixed(1)} ${toY(point.value).toFixed(1)}`,
                      )
                      .join(' ')
                    return (
                      <path
                        key={`${first.index}-${last.index}`}
                        d={linePath}
                        fill="none"
                        stroke={color}
                        strokeWidth={2}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    )
                  })}
                </g>
              )
            })}
        {props.kind === 'bar' ? (
          <line
            x1={padLeft}
            x2={padLeft + plotWidth}
            y1={baselineY}
            y2={baselineY}
            stroke="var(--hairline-strong)"
            strokeWidth={1}
          />
        ) : null}
        {props.xLabel ? (
          <text
            x={padLeft + plotWidth / 2}
            y={height - 6}
            textAnchor="middle"
            fontSize={10}
            fill="var(--stone)"
          >
            {props.xLabel}
          </text>
        ) : null}
        {props.yLabel ? (
          <text
            x={padLeft}
            y={padTop - 8}
            textAnchor="start"
            fontSize={10}
            fill="var(--stone)"
          >
            {props.yLabel}
          </text>
        ) : null}
      </svg>
      {activeCategory !== undefined && activeIndex !== null ? (
        <ChartTooltip
          title={activeCategory}
          rows={tooltipRows}
          left={Math.min(
            Math.max(xCenter(activeIndex), 72),
            Math.max(width - 72, 72),
          )}
          top={4}
        />
      ) : null}
    </>
  )
}

function PieChart({ props }: { props: GenerativeUiChartPieProps }) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null)
  const arcs = useMemo(
    () => buildPieArcs(props.slices, PIE_SIZE / 2, props.donut ? 32 : 0),
    [props.slices, props.donut],
  )
  const format = props.numberFormat
  const activeArc = activeIndex !== null ? arcs[activeIndex] : undefined
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="relative shrink-0">
        <svg
          aria-hidden="true"
          width={PIE_SIZE}
          height={PIE_SIZE}
          viewBox={`0 0 ${PIE_SIZE} ${PIE_SIZE}`}
        >
          {arcs.map((arc, index) => (
            <path
              key={arc.label}
              d={arc.path}
              fill={arc.color}
              fillRule="evenodd"
              stroke="var(--pure-white)"
              strokeWidth={1}
              opacity={activeIndex === null || activeIndex === index ? 1 : 0.55}
              onPointerEnter={() => setActiveIndex(index)}
              onPointerLeave={() => setActiveIndex(null)}
            />
          ))}
        </svg>
        {activeArc ? (
          <ChartTooltip
            title={activeArc.label}
            rows={[
              {
                name: 'Nilai',
                value: formatChartValue(activeArc.value, format, props.unit),
                color: activeArc.color,
              },
              {
                name: 'Porsi',
                value: `${activeArc.percent.toFixed(1)}%`,
                color: activeArc.color,
              },
            ]}
            top={4}
          />
        ) : null}
      </div>
      <ul className="flex min-w-0 flex-1 flex-col gap-1 text-[12px]">
        {arcs.map((arc, index) => (
          <li
            key={arc.label}
            className="flex items-center gap-1.5 text-stone"
            onPointerEnter={() => setActiveIndex(index)}
            onPointerLeave={() => setActiveIndex(null)}
          >
            <span
              aria-hidden="true"
              className="inline-block h-2.5 w-2.5 shrink-0 rounded-[2px]"
              style={{ background: arc.color }}
            />
            <span className="min-w-0 truncate text-ink">{arc.label}</span>
            <span className="ml-auto pl-2 tabular-nums text-ink">
              {formatChartValue(arc.value, format, props.unit)}
            </span>
            <span className="w-12 text-right tabular-nums text-stone">
              {arc.percent.toFixed(1)}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ScatterChart({
  props,
  width,
}: {
  props: GenerativeUiChartScatterProps
  width: number
}) {
  const [active, setActive] = useState<{
    series: number
    point: number
  } | null>(null)
  const height = props.height ?? 200
  const format = props.numberFormat
  const seriesColors = props.series.map((series, index) =>
    resolveChartColor(series.color, index),
  )
  const xs = props.series.flatMap((series) =>
    series.points.map((point) => point.x),
  )
  const ys = props.series.flatMap((series) =>
    series.points.map((point) => point.y),
  )
  const xScale = useMemo(() => computeChartScale(xs, false), [xs])
  const yScale = useMemo(() => computeChartScale(ys, false), [ys])
  const yTickLabels = yScale.ticks.map((tick) => formatChartValue(tick, format))
  const maxYTickLength = Math.max(
    ...yTickLabels.map((label) => label.length),
    3,
  )
  const padLeft = Math.min(96, Math.max(36, maxYTickLength * 6 + 12))
  const padRight = 14
  const padTop = props.yLabel ? 20 : 10
  const padBottom = props.xLabel ? 38 : 26
  const plotWidth = Math.max(width - padLeft - padRight, 60)
  const plotHeight = Math.max(height - padTop - padBottom, 40)
  const xRange = xScale.max - xScale.min || 1
  const yRange = yScale.max - yScale.min || 1
  const toX = (value: number) =>
    padLeft + ((value - xScale.min) / xRange) * plotWidth
  const toY = (value: number) =>
    padTop + plotHeight - ((value - yScale.min) / yRange) * plotHeight
  const xTickLabels = xScale.ticks.map((tick) => formatChartValue(tick, format))
  const xLabelStep = resolveChartLabelStep(xScale.ticks.length, plotWidth, 40)
  const activePoint =
    active !== null
      ? props.series[active.series]?.points[active.point]
      : undefined
  const activeSeries = active !== null ? props.series[active.series] : undefined

  return (
    <>
      <svg
        aria-hidden="true"
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
      >
        {yScale.ticks.map((tick, index) => {
          const y = toY(tick)
          return (
            <g key={`y-${tick}`}>
              <line
                x1={padLeft}
                x2={padLeft + plotWidth}
                y1={y}
                y2={y}
                stroke="var(--hairline)"
                strokeWidth={1}
              />
              <text
                x={padLeft - 6}
                y={y + 3}
                textAnchor="end"
                fontSize={10}
                fill="var(--stone)"
              >
                {yTickLabels[index]}
              </text>
            </g>
          )
        })}
        {xScale.ticks.map((tick, index) => {
          if (index % xLabelStep !== 0) return null
          return (
            <text
              key={`x-${tick}`}
              x={toX(tick)}
              y={padTop + plotHeight + 14}
              textAnchor="middle"
              fontSize={10}
              fill="var(--stone)"
            >
              {xTickLabels[index]}
            </text>
          )
        })}
        {props.series.map((series, seriesIndex) => {
          const color = seriesColors[seriesIndex] ?? 'var(--notion-blue)'
          return (
            <g key={series.name}>
              {series.points.map((point, pointIndex) => (
                <circle
                  key={`${series.name}:${point.x}:${point.y}`}
                  cx={toX(point.x)}
                  cy={toY(point.y)}
                  r={3.5}
                  fill={color}
                  fillOpacity={0.85}
                  stroke="var(--pure-white)"
                  strokeWidth={1}
                  onPointerEnter={() =>
                    setActive({ series: seriesIndex, point: pointIndex })
                  }
                  onPointerLeave={() => setActive(null)}
                >
                  <title>{`${series.name}: ${formatChartValue(point.x, format)}, ${formatChartValue(point.y, format, props.unit)}`}</title>
                </circle>
              ))}
            </g>
          )
        })}
        {props.xLabel ? (
          <text
            x={padLeft + plotWidth / 2}
            y={height - 6}
            textAnchor="middle"
            fontSize={10}
            fill="var(--stone)"
          >
            {props.xLabel}
          </text>
        ) : null}
        {props.yLabel ? (
          <text
            x={padLeft}
            y={padTop - 8}
            textAnchor="start"
            fontSize={10}
            fill="var(--stone)"
          >
            {props.yLabel}
          </text>
        ) : null}
      </svg>
      {activePoint && activeSeries ? (
        <ChartTooltip
          title={activeSeries.name}
          rows={[
            {
              name: props.xLabel ?? 'x',
              value: formatChartValue(activePoint.x, format),
              color: seriesColors[active?.series ?? 0] ?? 'var(--notion-blue)',
            },
            {
              name: props.yLabel ?? 'y',
              value: formatChartValue(activePoint.y, format, props.unit),
              color: seriesColors[active?.series ?? 0] ?? 'var(--notion-blue)',
            },
          ]}
          left={Math.min(
            Math.max(toX(activePoint.x), 72),
            Math.max(width - 72, 72),
          )}
          top={4}
        />
      ) : null}
    </>
  )
}

function ChartBody({
  props,
  width,
}: {
  props: GenerativeUiChartProps
  width: number
}) {
  if (props.kind === 'pie') return <PieChart props={props} />
  if (props.kind === 'scatter')
    return <ScatterChart props={props} width={width} />
  return <CartesianChart props={props} width={width} />
}

function ChartLegendItems({
  props,
}: {
  props: GenerativeUiChartProps
}): { name: string; color: string }[] {
  if (props.kind === 'pie') return []
  return props.series.map((series, index) => ({
    name: series.name,
    color: resolveChartColor(series.color, index),
  }))
}

function ChartData({ props }: { props: GenerativeUiChartProps }): ReactNode {
  const format: GenerativeUiNumberFormat | undefined = props.numberFormat
  if (props.kind === 'pie') {
    return (
      <ChartDataTable
        columns={['Label', 'Nilai']}
        rows={props.slices.map((slice) => [
          slice.label,
          formatChartValue(slice.value, format, props.unit),
        ])}
      />
    )
  }
  if (props.kind === 'scatter') {
    return (
      <ChartDataTable
        columns={['Seri', props.xLabel ?? 'x', props.yLabel ?? 'y']}
        rows={props.series.flatMap((series) =>
          series.points.map((point) => [
            series.name,
            formatChartValue(point.x, format),
            formatChartValue(point.y, format, props.unit),
          ]),
        )}
      />
    )
  }
  return (
    <ChartDataTable
      columns={['Kategori', ...props.series.map((series) => series.name)]}
      rows={props.categories.map((category, index) => [
        category,
        ...props.series.map((series) => {
          const value = series.values[index] ?? null
          return value === null
            ? '—'
            : formatChartValue(value, format, props.unit)
        }),
      ])}
    />
  )
}

export function ChartView({ props }: { props: GenerativeUiChartProps }) {
  const { containerRef, width } = useContainerWidth()
  const legend = ChartLegendItems({ props })
  const title = props.title
  const caption = props.caption
  const ariaLabel = title ?? `Grafik ${props.kind}`
  return (
    <ChartFrame
      title={title}
      caption={caption}
      ariaLabel={ariaLabel}
      table={<ChartData props={props} />}
    >
      <div ref={containerRef} className="relative min-w-0 w-full">
        <div className="flex min-w-0 flex-col gap-2">
          <ChartBody props={props} width={width} />
          {legend.length > 1 ? <ChartLegend items={legend} /> : null}
        </div>
      </div>
    </ChartFrame>
  )
}
