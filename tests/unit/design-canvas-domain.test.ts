import { describe, expect, it } from 'vitest'
import { computeAdaptiveGridMetrics } from '../../src/lib/design/adaptive-grid'
import {
  classifyWheelGesture,
  isCanvasControlTarget,
  isEditableTarget,
  normalizeWheelDelta,
} from '../../src/lib/design/canvas-gesture'
import {
  clampZoom,
  computeArrangeView,
  computeFitView,
  computeInitialPositions,
  computeInitialViewport,
  DESIGN_CANVAS_MAX_ZOOM,
  DESIGN_CANVAS_MIN_ZOOM,
  DESIGN_FRAME_GAP_PX,
  DESIGN_TOOLBAR_SAFE_AREA_PX,
  hasOverlappingFrames,
  headerScaleForZoom,
  parseStoredCanvasView,
  resolveFrameBounds,
  screenDeltaToCanvas,
  screenRectForFrame,
  screenRectIntersectsViewport,
  viewportToWorld,
  worldToViewport,
  zoomAtPoint,
} from '../../src/lib/design/canvas-layout'

describe('design canvas domain math', () => {
  it('converts between world and viewport coordinates losslessly', () => {
    const view = { zoom: 0.75, pan: { x: 140, y: -60 } }
    const worldPoint = { x: 320, y: 480 }
    const screenPoint = worldToViewport(worldPoint, view)
    expect(screenPoint).toEqual({ x: 380, y: 300 })
    const back = viewportToWorld(screenPoint, view)
    expect(back.x).toBeCloseTo(worldPoint.x, 6)
    expect(back.y).toBeCloseTo(worldPoint.y, 6)
  })

  it('scales frame drag deltas inversely with zoom', () => {
    expect(screenDeltaToCanvas({ x: 50, y: -25 }, 0.5)).toEqual({
      x: 100,
      y: -50,
    })
    expect(screenDeltaToCanvas({ x: 50, y: -25 }, 2)).toEqual({
      x: 25,
      y: -12.5,
    })
    expect(screenDeltaToCanvas({ x: 50, y: -25 }, 1)).toEqual({
      x: 50,
      y: -25,
    })
  })

  it('keeps the world point anchored under the pointer when zooming', () => {
    const view = { zoom: 0.8, pan: { x: 40, y: 20 } }
    const pointer = { x: 300, y: 240 }
    const before = viewportToWorld(pointer, view)
    const zoomed = zoomAtPoint(view, pointer, 1.4)
    const after = viewportToWorld(pointer, zoomed)
    expect(after.x).toBeCloseTo(before.x, 6)
    expect(after.y).toBeCloseTo(before.y, 6)
  })

  it('validates zoom bounds and rejects invalid stored viewports', () => {
    expect(clampZoom(0.001)).toBe(DESIGN_CANVAS_MIN_ZOOM)
    expect(clampZoom(10)).toBe(DESIGN_CANVAS_MAX_ZOOM)
    expect(clampZoom(Number.NaN)).toBe(1)
    expect(parseStoredCanvasView(null)).toBeNull()
    expect(parseStoredCanvasView({ zoom: 0, pan: { x: 0, y: 0 } })).toBeNull()
    expect(
      parseStoredCanvasView({ zoom: 1, pan: { x: Number.NaN, y: 0 } }),
    ).toBeNull()
    expect(parseStoredCanvasView({ zoom: 5, pan: { x: 10, y: 20 } })).toEqual({
      zoom: DESIGN_CANVAS_MAX_ZOOM,
      pan: { x: 10, y: 20 },
    })
  })

  it('arranges mixed-dimension frames into one non-overlapping horizontal row', () => {
    const frames = [
      { id: 'desktop', width: 1440, height: 900 },
      { id: 'tablet', width: 768, height: 1024 },
      { id: 'mobile', width: 390, height: 844 },
    ]
    const positions = computeInitialPositions(frames)
    const desktopPos = positions.get('desktop')
    const tabletPos = positions.get('tablet')
    const mobilePos = positions.get('mobile')
    expect(desktopPos).toEqual({ x: 80, y: 80 })
    expect(tabletPos).toEqual({
      x: 80 + 1440 + DESIGN_FRAME_GAP_PX,
      y: 80,
    })
    expect(mobilePos).toEqual({
      x: 80 + 1440 + DESIGN_FRAME_GAP_PX + 768 + DESIGN_FRAME_GAP_PX,
      y: 80,
    })

    const bounds = resolveFrameBounds(
      frames.map((f) => ({ ...f, position: positions.get(f.id) ?? { x: 0, y: 0 } })),
    )
    expect(hasOverlappingFrames(bounds)).toBe(false)
  })

  it('centers a single frame at readable scale and respects toolbar safe area', () => {
    const bounds = resolveFrameBounds([
      { id: 'home', width: 390, height: 844, position: { x: 80, y: 80 } },
    ])
    const available = { width: 900, height: 800 }
    const view = computeInitialViewport(bounds, available)
    const rect = screenRectForFrame(bounds[0], view)

    expect(rect.x).toBeGreaterThanOrEqual(0)
    expect(rect.x + rect.width).toBeLessThanOrEqual(available.width)
    expect(rect.y).toBeGreaterThanOrEqual(0)
    expect(rect.y + rect.height).toBeLessThanOrEqual(
      available.height - DESIGN_TOOLBAR_SAFE_AREA_PX + 1,
    )
    expect(view.zoom).toBeGreaterThan(0.5)
    expect(view.zoom).toBeLessThanOrEqual(1)
  })

  it('focuses the primary frame on multi-frame initial viewport instead of fit-all thumbnailing', () => {
    const frames = Array.from({ length: 4 }, (_, i) => ({
      id: `screen-${i + 1}`,
      width: 1440,
      height: 900,
    }))
    const positions = computeInitialPositions(frames)
    const bounds = resolveFrameBounds(
      frames.map((f) => ({ ...f, position: positions.get(f.id) ?? { x: 0, y: 0 } })),
    )
    const available = { width: 760, height: 700 }
    const initial = computeInitialViewport(bounds, available)
    const fitAll = computeFitView(bounds, available)

    expect(initial.zoom).toBeGreaterThan(fitAll.zoom * 2)
    const firstRect = screenRectForFrame(bounds[0], initial)
    expect(firstRect.x).toBeGreaterThanOrEqual(0)
    expect(firstRect.x + firstRect.width).toBeLessThanOrEqual(available.width)
  })

  it('fits all frames within the available viewport on Fit View', () => {
    const frames = [
      { id: 'a', width: 1440, height: 900 },
      { id: 'b', width: 390, height: 844 },
    ]
    const positions = computeInitialPositions(frames)
    const bounds = resolveFrameBounds(
      frames.map((f) => ({ ...f, position: positions.get(f.id) ?? { x: 0, y: 0 } })),
    )
    const available = { width: 800, height: 600 }
    const fit = computeFitView(bounds, available)

    for (const bound of bounds) {
      const rect = screenRectForFrame(bound, fit)
      expect(rect.x).toBeGreaterThanOrEqual(0)
      expect(rect.y).toBeGreaterThanOrEqual(0)
      expect(rect.x + rect.width).toBeLessThanOrEqual(available.width + 1)
      expect(rect.y + rect.height).toBeLessThanOrEqual(
        available.height - DESIGN_TOOLBAR_SAFE_AREA_PX + 1,
      )
    }
  })

  it('keeps the selected frame visible after Arrange', () => {
    const frames = [
      { id: 'first', width: 390, height: 844 },
      { id: 'second', width: 390, height: 844 },
      { id: 'third', width: 390, height: 844 },
    ]
    const positions = computeInitialPositions(frames)
    const bounds = resolveFrameBounds(
      frames.map((f) => ({ ...f, position: positions.get(f.id) ?? { x: 0, y: 0 } })),
    )
    const available = { width: 760, height: 700 }
    const view = computeArrangeView(bounds, available, 'third')
    const thirdRect = screenRectForFrame(bounds[2], view)
    expect(screenRectIntersectsViewport(thirdRect, available)).toBe(true)
  })

  it('culls offscreen frames and keeps header scale bounded', () => {
    const view = { zoom: 1, pan: { x: 0, y: 0 } }
    const offscreen = screenRectForFrame(
      { frameId: 'far', x: 5000, y: 0, width: 390, height: 844 },
      view,
    )
    expect(
      screenRectIntersectsViewport(offscreen, { width: 800, height: 600 }),
    ).toBe(false)
    expect(headerScaleForZoom(0.05)).toBe(1)
    expect(headerScaleForZoom(1)).toBe(1)
    expect(headerScaleForZoom(2)).toBe(2)
  })

  it('classifies wheel gestures and adaptive dot-grid metrics', () => {
    expect(
      classifyWheelGesture({ deltaX: 0, deltaY: 120, deltaMode: 0 }),
    ).toBe('pan')
    expect(
      classifyWheelGesture({
        deltaX: 0,
        deltaY: 120,
        deltaMode: 0,
        ctrlKey: true,
      }),
    ).toBe('zoom')
    expect(
      classifyWheelGesture({
        deltaX: 0,
        deltaY: 120,
        deltaMode: 0,
        metaKey: true,
      }),
    ).toBe('zoom')
    expect(normalizeWheelDelta(2, 1, 600)).toBe(32)
    expect(normalizeWheelDelta(1, 2, 600)).toBe(600)

    const grid1 = computeAdaptiveGridMetrics({ x: 0, y: 0, zoom: 1 })
    const gridLow = computeAdaptiveGridMetrics({ x: -120, y: 40, zoom: 0.25 })
    expect(grid1.level).toBe(0)
    expect(gridLow.level).toBeGreaterThan(grid1.level)
    expect(gridLow.offsetX).toBeGreaterThanOrEqual(0)
    expect(gridLow.offsetY).toBeGreaterThanOrEqual(0)
  })

  it('distinguishes gesture surfaces from toolbar controls and editable inputs', () => {
    const surfaceButton = document.createElement('button')
    surfaceButton.setAttribute('data-canvas-gesture-surface', '')
    const toolbarButton = document.createElement('button')
    const input = document.createElement('input')

    expect(isCanvasControlTarget(surfaceButton)).toBe(false)
    expect(isCanvasControlTarget(toolbarButton)).toBe(true)
    expect(isEditableTarget(input)).toBe(true)
    expect(isEditableTarget(toolbarButton)).toBe(false)
  })
})
