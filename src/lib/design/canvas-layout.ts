import {
  DESIGN_MAX_ZOOM,
  DESIGN_MIN_ZOOM,
  type DesignCanvasViewport,
  type DesignDevice,
  type DesignFrame,
  type DesignPoint,
} from './contracts'

export const DESIGN_CANVAS_MIN_ZOOM = DESIGN_MIN_ZOOM
export const DESIGN_CANVAS_MAX_ZOOM = DESIGN_MAX_ZOOM
export const DESIGN_FRAME_HEADER_PX = 28
export const DESIGN_FRAME_GAP_PX = 112
export const DESIGN_CANVAS_PADDING_PX = 80
export const DESIGN_TOOLBAR_SAFE_AREA_PX = 72
export const DESIGN_MAX_INITIAL_ZOOM = 1

export const DESIGN_DEVICE_VIEWPORTS: Record<
  DesignDevice,
  { width: number; height: number }
> = {
  desktop: { width: 1440, height: 900 },
  tablet: { width: 768, height: 1024 },
  mobile: { width: 390, height: 844 },
}

export type CanvasView = DesignCanvasViewport

export type FrameBounds = {
  frameId: string
  x: number
  y: number
  width: number
  height: number
}

export type FrameScreenRect = {
  x: number
  y: number
  width: number
  height: number
}

export type ContentBox = {
  x: number
  y: number
  width: number
  height: number
}

export type CanvasSize = {
  width: number
  height: number
}

export function deviceForDimensions(
  width: number,
  _height: number,
): DesignDevice {
  if (width <= 500) return 'mobile'
  if (width <= 1024) return 'tablet'
  return 'desktop'
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1
  return Math.min(
    DESIGN_CANVAS_MAX_ZOOM,
    Math.max(DESIGN_CANVAS_MIN_ZOOM, zoom),
  )
}

export function parseStoredCanvasView(
  viewport: { zoom: number; pan: { x: number; y: number } } | null | undefined,
): CanvasView | null {
  if (!viewport) return null
  if (!Number.isFinite(viewport.zoom) || viewport.zoom <= 0) return null
  if (!Number.isFinite(viewport.pan.x) || !Number.isFinite(viewport.pan.y)) {
    return null
  }
  return {
    zoom: clampZoom(viewport.zoom),
    pan: { x: viewport.pan.x, y: viewport.pan.y },
  }
}

export function computeInitialPositions(
  frames: readonly { id: string; width: number; height: number }[],
): Map<string, DesignPoint> {
  const positions = new Map<string, DesignPoint>()
  let cursorX = DESIGN_CANVAS_PADDING_PX
  for (const frame of frames) {
    positions.set(frame.id, { x: cursorX, y: DESIGN_CANVAS_PADDING_PX })
    cursorX += frame.width + DESIGN_FRAME_GAP_PX
  }
  return positions
}

export function resolveFrameBounds(
  frames: readonly Pick<DesignFrame, 'id' | 'width' | 'height' | 'position'>[],
  positionOverrides?: ReadonlyMap<string, DesignPoint>,
): FrameBounds[] {
  const fallbackPositions = computeInitialPositions(frames)
  return frames.map((frame) => {
    const position = positionOverrides?.get(frame.id) ??
      frame.position ??
      fallbackPositions.get(frame.id) ?? {
        x: DESIGN_CANVAS_PADDING_PX,
        y: DESIGN_CANVAS_PADDING_PX,
      }
    return {
      frameId: frame.id,
      x: position.x,
      y: position.y,
      width: frame.width,
      height: DESIGN_FRAME_HEADER_PX + frame.height,
    }
  })
}

export function hasOverlappingFrames(bounds: readonly FrameBounds[]): boolean {
  for (let i = 0; i < bounds.length; i++) {
    for (let j = i + 1; j < bounds.length; j++) {
      const a = bounds[i]
      const b = bounds[j]
      if (
        a.x < b.x + b.width &&
        b.x < a.x + a.width &&
        a.y < b.y + b.height &&
        b.y < a.y + a.height
      ) {
        return true
      }
    }
  }
  return false
}

export function worldToViewport(
  point: DesignPoint,
  view: CanvasView,
): DesignPoint {
  return {
    x: view.pan.x + point.x * view.zoom,
    y: view.pan.y + point.y * view.zoom,
  }
}

export function viewportToWorld(
  point: DesignPoint,
  view: CanvasView,
): DesignPoint {
  const safeZoom = view.zoom === 0 ? 1 : view.zoom
  return {
    x: (point.x - view.pan.x) / safeZoom,
    y: (point.y - view.pan.y) / safeZoom,
  }
}

export function screenDeltaToCanvas(
  delta: DesignPoint,
  zoom: number,
): DesignPoint {
  const safeZoom = zoom === 0 ? 1 : zoom
  return { x: delta.x / safeZoom, y: delta.y / safeZoom }
}

export function labelScaleForZoom(zoom: number): number {
  const safeZoom = zoom > 0 ? zoom : 1
  return Math.min(3, Math.max(1, 1 / clampZoom(safeZoom)))
}

export function headerScaleForZoom(zoom: number): number {
  const safeZoom = zoom > 0 ? zoom : 1
  return Math.min(3, Math.max(1, safeZoom * labelScaleForZoom(safeZoom)))
}

export function screenRectForFrame(
  bound: FrameBounds,
  view: CanvasView,
): FrameScreenRect {
  return {
    x: view.pan.x + bound.x * view.zoom,
    y: view.pan.y + bound.y * view.zoom,
    width: bound.width * view.zoom,
    height: bound.height * view.zoom,
  }
}

export function screenRectIntersectsViewport(
  rect: FrameScreenRect,
  viewportSize: CanvasSize,
): boolean {
  if (viewportSize.width <= 0 || viewportSize.height <= 0) return true
  return (
    rect.x + rect.width > 0 &&
    rect.y + rect.height > 0 &&
    rect.x < viewportSize.width &&
    rect.y < viewportSize.height
  )
}

export function computeContentBox(
  bounds: readonly FrameBounds[],
): ContentBox | null {
  if (bounds.length === 0) return null
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const bound of bounds) {
    minX = Math.min(minX, bound.x)
    minY = Math.min(minY, bound.y)
    maxX = Math.max(maxX, bound.x + bound.width)
    maxY = Math.max(maxY, bound.y + bound.height)
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

function fitBoxToAvailable(
  box: ContentBox,
  available: CanvasSize,
  paddingX: number,
  paddingTop: number,
  paddingBottom: number,
  maxZoomCap: number,
): CanvasView {
  const usableWidth = Math.max(1, available.width - paddingX * 2)
  const usableHeight = Math.max(
    1,
    available.height - paddingTop - paddingBottom,
  )
  const rawZoom = Math.min(usableWidth / box.width, usableHeight / box.height)
  const zoom = Math.min(maxZoomCap, clampZoom(rawZoom))
  const verticalCenterOffset = (paddingTop - paddingBottom) / 2
  return {
    zoom,
    pan: {
      x: (available.width - box.width * zoom) / 2 - box.x * zoom,
      y:
        (available.height - box.height * zoom) / 2 +
        verticalCenterOffset -
        box.y * zoom,
    },
  }
}

export function computeFitView(
  bounds: readonly FrameBounds[],
  available: CanvasSize,
): CanvasView {
  const box = computeContentBox(bounds)
  if (!box || available.width <= 0 || available.height <= 0) {
    return { zoom: 1, pan: { x: 0, y: 0 } }
  }
  return fitBoxToAvailable(
    box,
    available,
    40,
    40,
    DESIGN_TOOLBAR_SAFE_AREA_PX,
    DESIGN_CANVAS_MAX_ZOOM,
  )
}

export function computeFocusView(
  bound: FrameBounds,
  available: CanvasSize,
  maxZoomCap = DESIGN_MAX_INITIAL_ZOOM,
): CanvasView {
  if (available.width <= 0 || available.height <= 0) {
    return { zoom: 1, pan: { x: 0, y: 0 } }
  }
  return fitBoxToAvailable(
    bound,
    available,
    48,
    40,
    DESIGN_TOOLBAR_SAFE_AREA_PX,
    maxZoomCap,
  )
}

export function computeInitialViewport(
  bounds: readonly FrameBounds[],
  available: CanvasSize,
): CanvasView {
  if (bounds.length === 0 || available.width <= 0 || available.height <= 0) {
    return { zoom: 1, pan: { x: 0, y: 0 } }
  }
  const primary = bounds[0]
  if (bounds.length === 1) {
    return computeFocusView(primary, available, DESIGN_MAX_INITIAL_ZOOM)
  }
  const focused = computeFocusView(primary, available, DESIGN_MAX_INITIAL_ZOOM)
  const leadingPadding = Math.min(48, Math.max(20, available.width * 0.05))
  const framePixelWidth = primary.width * focused.zoom
  const panX =
    framePixelWidth + leadingPadding * 2 < available.width
      ? leadingPadding - primary.x * focused.zoom
      : focused.pan.x
  return {
    zoom: focused.zoom,
    pan: { x: panX, y: focused.pan.y },
  }
}

export function computeArrangeView(
  bounds: readonly FrameBounds[],
  available: CanvasSize,
  selectedFrameId?: string | null,
): CanvasView {
  if (bounds.length === 0) return { zoom: 1, pan: { x: 0, y: 0 } }
  const selected = selectedFrameId
    ? bounds.find((bound) => bound.frameId === selectedFrameId)
    : undefined
  if (selected && available.width > 0 && available.height > 0) {
    return computeFocusView(selected, available, DESIGN_MAX_INITIAL_ZOOM)
  }
  return computeInitialViewport(bounds, available)
}

export function zoomAtPoint(
  view: CanvasView,
  point: DesignPoint,
  nextZoom: number,
): CanvasView {
  const zoom = clampZoom(nextZoom)
  if (view.zoom === zoom) return view
  const ratio = zoom / view.zoom
  return {
    zoom,
    pan: {
      x: point.x - (point.x - view.pan.x) * ratio,
      y: point.y - (point.y - view.pan.y) * ratio,
    },
  }
}
