export type CanvasGridViewport = {
  x: number
  y: number
  zoom: number
}

export type AdaptiveGridMetrics = {
  level: number
  worldSpacing: number
  screenSpacing: number
  majorWorldSpacing: number
  majorScreenSpacing: number
  dotDiameter: number
  majorDotDiameter: number
  minorOpacity: number
  transition: number
  offsetX: number
  offsetY: number
}

export const ADAPTIVE_GRID_BASE_WORLD_SPACING = 20
export const ADAPTIVE_GRID_BASE_DOT_DIAMETER = 1.8
export const ADAPTIVE_GRID_TRANSITION_START_PX = 14
export const ADAPTIVE_GRID_TRANSITION_END_PX = 10
export const ADAPTIVE_GRID_LEVEL_MULTIPLIER = 2
export const ADAPTIVE_GRID_MIN_DOT_DIAMETER = 0.9

const BASE_DOT_RATIO =
  ADAPTIVE_GRID_BASE_DOT_DIAMETER / ADAPTIVE_GRID_BASE_WORLD_SPACING

export function smoothstep(value: number): number {
  const clamped = Math.max(0, Math.min(1, value))
  return clamped * clamped * (3 - 2 * clamped)
}

export function positiveModulo(value: number, modulo: number): number {
  return ((value % modulo) + modulo) % modulo
}

export function computeAdaptiveGridMetrics(
  viewport: CanvasGridViewport | null | undefined,
): AdaptiveGridMetrics {
  const zoom =
    viewport && Number.isFinite(viewport.zoom) && viewport.zoom > 0
      ? viewport.zoom
      : 1
  const x = viewport && Number.isFinite(viewport.x) ? viewport.x : 0
  const y = viewport && Number.isFinite(viewport.y) ? viewport.y : 0

  const level = Math.max(0, Math.floor(Math.log2(1 / zoom)))
  const worldSpacing =
    ADAPTIVE_GRID_BASE_WORLD_SPACING * ADAPTIVE_GRID_LEVEL_MULTIPLIER ** level
  const screenSpacing = worldSpacing * zoom

  const transition = smoothstep(
    (ADAPTIVE_GRID_TRANSITION_START_PX - screenSpacing) /
      (ADAPTIVE_GRID_TRANSITION_START_PX - ADAPTIVE_GRID_TRANSITION_END_PX),
  )

  const majorWorldSpacing = worldSpacing * ADAPTIVE_GRID_LEVEL_MULTIPLIER
  const majorScreenSpacing = majorWorldSpacing * zoom
  const dotDiameter = Math.max(
    ADAPTIVE_GRID_MIN_DOT_DIAMETER,
    screenSpacing * BASE_DOT_RATIO,
  )
  const coarseDotDiameter = Math.max(
    ADAPTIVE_GRID_MIN_DOT_DIAMETER,
    majorScreenSpacing * BASE_DOT_RATIO,
  )
  const majorDotDiameter =
    dotDiameter + (coarseDotDiameter - dotDiameter) * transition
  const offsetX = positiveModulo(x - majorScreenSpacing / 4, majorScreenSpacing)
  const offsetY = positiveModulo(y - majorScreenSpacing / 4, majorScreenSpacing)

  return {
    level,
    worldSpacing,
    screenSpacing,
    majorWorldSpacing,
    majorScreenSpacing,
    dotDiameter,
    majorDotDiameter,
    minorOpacity: 1 - transition,
    transition,
    offsetX,
    offsetY,
  }
}
