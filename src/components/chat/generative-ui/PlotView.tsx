import { useMemo } from 'react'
import {
  type CalcValue,
  evaluateCalcExpression,
  formatCalcNumber,
} from '@/lib/generative-ui/calc'
import {
  buildChartSegments,
  computeChartScale,
} from '@/lib/generative-ui/chart'
import type { GenerativeUiPlotProps } from '@/lib/generative-ui/schema'
import type { GenerativeUiRenderContext } from './registry'

const PLOT_WIDTH = 560

function axisTicks(min: number, max: number): number[] {
  const scale = computeChartScale([min, max], false)
  return scale.ticks.filter((tick) => tick >= min - 1e-9 && tick <= max + 1e-9)
}

function formatTick(value: number): string {
  return formatCalcNumber(value, { style: 'number', digits: 2 })
}

export function PlotView({
  props,
  ctx,
}: {
  props: GenerativeUiPlotProps
  ctx: GenerativeUiRenderContext
}) {
  const samples = props.samples ?? 120
  const height = props.height ?? 220
  const domainWidth = props.xMax - props.xMin
  const points = useMemo(() => {
    const resolver = (key: string): CalcValue | undefined => {
      if (key === 'x') return 0
      if (Object.hasOwn(ctx.state, key)) return ctx.state[key]
      return ctx.derived.values[key]
    }
    const values: (number | null)[] = []
    for (let index = 0; index < samples; index++) {
      const x = props.xMin + (domainWidth * index) / (samples - 1)
      const result = evaluateCalcExpression(props.expression, (key) =>
        key === 'x' ? x : resolver(key),
      )
      values.push(
        result.ok &&
          typeof result.value === 'number' &&
          Number.isFinite(result.value)
          ? result.value
          : null,
      )
    }
    return values
  }, [
    props.expression,
    props.xMin,
    domainWidth,
    samples,
    ctx.state,
    ctx.derived,
  ])

  const validValues = points.filter((value): value is number => value !== null)
  const yScale =
    props.yMin !== undefined && props.yMax !== undefined
      ? {
          min: props.yMin,
          max: props.yMax,
          ticks: axisTicks(props.yMin, props.yMax),
        }
      : computeChartScale(validValues, false)
  const yRange = yScale.max - yScale.min || 1
  const xTicks = axisTicks(props.xMin, props.xMax)
  const yTickLabels = yScale.ticks.map(formatTick)
  const padLeft = Math.min(
    96,
    Math.max(
      36,
      Math.max(...yTickLabels.map((label) => label.length), 3) * 6 + 12,
    ),
  )
  const padRight = 14
  const padTop = props.yLabel ? 20 : 10
  const padBottom = props.xLabel ? 38 : 26
  const plotWidth = Math.max(PLOT_WIDTH - padLeft - padRight, 60)
  const plotHeight = Math.max(height - padTop - padBottom, 40)
  const toX = (x: number) =>
    padLeft + ((x - props.xMin) / (props.xMax - props.xMin || 1)) * plotWidth
  const toY = (y: number) =>
    padTop + plotHeight - ((y - yScale.min) / yRange) * plotHeight
  const baselineY = toY(0)
  const zeroX = toX(0)

  return (
    <figure className="m-0 flex min-w-0 flex-col gap-2">
      {props.title ? (
        <figcaption className="text-[13px] font-medium leading-snug text-ink">
          {props.title}
        </figcaption>
      ) : null}
      {validValues.length === 0 ? (
        <p className="text-[13px] leading-relaxed text-stone">
          Tidak ada nilai valid pada domain ini.
        </p>
      ) : (
        <div className="relative min-w-0 w-full">
          <svg
            viewBox={`0 0 ${PLOT_WIDTH} ${height}`}
            role="img"
            aria-label={props.title ?? 'Grafik fungsi'}
            className="h-auto w-full"
          >
            {yScale.ticks.map((tick, index) => {
              const y = toY(tick)
              if (y < padTop - 1 || y > padTop + plotHeight + 1) return null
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
            {xTicks.map((tick) => (
              <text
                key={`x-${tick}`}
                x={toX(tick)}
                y={padTop + plotHeight + 14}
                textAnchor="middle"
                fontSize={10}
                fill="var(--stone)"
              >
                {formatTick(tick)}
              </text>
            ))}
            {zeroX >= padLeft && zeroX <= padLeft + plotWidth ? (
              <line
                x1={zeroX}
                x2={zeroX}
                y1={padTop}
                y2={padTop + plotHeight}
                stroke="var(--hairline-strong)"
                strokeWidth={1}
              />
            ) : null}
            {baselineY >= padTop && baselineY <= padTop + plotHeight ? (
              <line
                x1={padLeft}
                x2={padLeft + plotWidth}
                y1={baselineY}
                y2={baselineY}
                stroke="var(--hairline-strong)"
                strokeWidth={1}
              />
            ) : null}
            {buildChartSegments(points).map((segment) => {
              if (segment.length === 1) {
                const point = segment[0]
                if (!point) return null
                return (
                  <circle
                    key={`dot-${point.index}`}
                    cx={toX(
                      props.xMin + (domainWidth * point.index) / (samples - 1),
                    )}
                    cy={toY(point.value)}
                    r={2.5}
                    fill="var(--notion-blue)"
                  />
                )
              }
              const path = segment
                .map((point, index) => {
                  const x =
                    props.xMin + (domainWidth * point.index) / (samples - 1)
                  return `${index === 0 ? 'M' : 'L'} ${toX(x).toFixed(2)} ${toY(point.value).toFixed(2)}`
                })
                .join(' ')
              return (
                <path
                  key={`seg-${segment[0]?.index ?? 0}`}
                  d={path}
                  fill="none"
                  stroke="var(--notion-blue)"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )
            })}
            {props.annotations?.map((annotation) => (
              <g key={`${annotation.x}-${annotation.y}-${annotation.label}`}>
                <circle
                  cx={toX(annotation.x)}
                  cy={toY(annotation.y)}
                  r={3}
                  fill="var(--coral)"
                />
                <text
                  x={toX(annotation.x) + 6}
                  y={toY(annotation.y) - 5}
                  fontSize={10}
                  fill="var(--ink)"
                >
                  {annotation.label}
                </text>
              </g>
            ))}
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
                {props.unit ? ` (${props.unit})` : ''}
              </text>
            ) : null}
          </svg>
        </div>
      )}
      {props.caption ? (
        <p className="text-[12px] leading-snug text-stone">{props.caption}</p>
      ) : null}
    </figure>
  )
}
