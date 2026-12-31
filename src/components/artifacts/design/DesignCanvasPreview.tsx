import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  classifyWheelGesture,
  isCanvasControlTarget,
  isEditableTarget,
  normalizeWheelDelta,
} from '@/lib/design/canvas-gesture'
import {
  type CanvasSize,
  type CanvasView,
  clampZoom,
  computeArrangeView,
  computeFitView,
  computeInitialPositions,
  computeInitialViewport,
  type FrameBounds,
  headerScaleForZoom,
  parseStoredCanvasView,
  resolveFrameBounds,
  screenDeltaToCanvas,
  zoomAtPoint,
} from '@/lib/design/canvas-layout'
import {
  type DesignCanvasDocument,
  type DesignCanvasLayoutPatch,
  type DesignCanvasLayoutState,
  type DesignPoint,
  reconcileDesignLayout,
} from '@/lib/design/contracts'
import {
  type DesignCanvasTool,
  DesignCanvasToolbar,
} from './DesignCanvasToolbar'
import { DesignDotGrid } from './DesignDotGrid'
import { DesignFrame, DesignFrameScreenOverlay } from './DesignFrame'
import { useDesignCanvasDocument } from './useDesignCanvasDocument'

type PanGesture = {
  startClient: DesignPoint
  startPan: DesignPoint
}

type DragGesture = {
  frameId: string
  startClient: DesignPoint
  origin: DesignPoint
  moved: boolean
}

const DRAG_THRESHOLD_PX = 3
const VIEWPORT_PERSIST_DEBOUNCE_MS = 800
const ZOOM_STEP_FACTOR = 1.25

export type DesignCanvasPersistHandler = (
  patch: DesignCanvasLayoutPatch,
) => Promise<void> | void

export type DesignCanvasSurfaceProps = {
  document: DesignCanvasDocument
  layoutState?: DesignCanvasLayoutState | null
  layoutStateReady?: boolean
  onPersistLayout?: DesignCanvasPersistHandler
  onSelectedFrameChange?: (frameId: string | null) => void
}

export function DesignCanvasSurface({
  document: designDoc,
  layoutState,
  layoutStateReady = true,
  onPersistLayout,
  onSelectedFrameChange,
}: DesignCanvasSurfaceProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState<CanvasSize>({ width: 0, height: 0 })
  const sizeRef = useRef(size)
  sizeRef.current = size

  const [view, setView] = useState<CanvasView | null>(() =>
    parseStoredCanvasView(layoutState?.viewport),
  )
  const viewRef = useRef(view)
  viewRef.current = view
  const userNavigatedRef = useRef(false)
  const lastPersistedViewportRef = useRef<string>(
    layoutState?.viewport
      ? JSON.stringify({
          zoom: layoutState.viewport.zoom,
          pan: layoutState.viewport.pan,
        })
      : '',
  )
  const viewportDirtyRef = useRef(false)
  const persistTimerRef = useRef<number | undefined>(undefined)
  const mountedRef = useRef(true)
  const framePersistSeqRef = useRef<Record<string, number>>({})
  const arrangePersistSeqRef = useRef(0)
  const [layoutError, setLayoutError] = useState<string | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const [tool, setTool] = useState<DesignCanvasTool>('select')
  const [spacePan, setSpacePan] = useState(false)
  const panMode = tool === 'pan' || spacePan

  const [selectedFrameId, setSelectedFrameId] = useState<string | null>(null)
  const selectedRef = useRef(selectedFrameId)
  selectedRef.current = selectedFrameId

  const [positionOverrides, setPositionOverrides] = useState<
    Record<string, DesignPoint>
  >({})
  const positionOverridesRef = useRef(positionOverrides)
  positionOverridesRef.current = positionOverrides
  const [dragPositions, setDragPositions] = useState<
    Record<string, DesignPoint>
  >({})
  const dragPositionsRef = useRef<Record<string, DesignPoint>>({})
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [panning, setPanning] = useState(false)

  const panGestureRef = useRef<PanGesture | null>(null)
  const dragGestureRef = useRef<DragGesture | null>(null)
  const persistRef = useRef(onPersistLayout)
  persistRef.current = onPersistLayout
  const selectCallbackRef = useRef(onSelectedFrameChange)
  selectCallbackRef.current = onSelectedFrameChange

  const frames = useMemo(() => {
    const reconciled = reconcileDesignLayout(designDoc.frames, layoutState)
    return reconciled.map((frame) => {
      const override = positionOverrides[frame.id]
      return override ? { ...frame, position: override } : frame
    })
  }, [designDoc.frames, layoutState, positionOverrides])

  const bounds = useMemo(() => resolveFrameBounds(frames), [frames])
  const boundsRef = useRef(bounds)
  boundsRef.current = bounds

  const frameById = useMemo(
    () => new Map(frames.map((frame) => [frame.id, frame])),
    [frames],
  )

  const setSelection = useCallback((nextId: string | null) => {
    if (selectedRef.current === nextId) return
    selectedRef.current = nextId
    setSelectedFrameId(nextId)
    selectCallbackRef.current?.(nextId)
  }, [])

  useEffect(() => {
    if (selectedFrameId && !frameById.has(selectedFrameId)) {
      setSelection(null)
    }
  }, [frameById, selectedFrameId, setSelection])

  useLayoutEffect(() => {
    const element = containerRef.current
    if (!element) return
    const measure = () => {
      setSize({ width: element.clientWidth, height: element.clientHeight })
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const serverFrames = layoutState?.frames
    if (!serverFrames) return
    const current = positionOverridesRef.current
    const entries = Object.entries(current)
    if (entries.length === 0) return
    let changed = false
    const next: Record<string, DesignPoint> = {}
    for (const [id, point] of entries) {
      const saved = serverFrames[id]?.position
      if (saved && saved.x === point.x && saved.y === point.y) {
        changed = true
        continue
      }
      next[id] = point
    }
    if (changed) {
      positionOverridesRef.current = next
      setPositionOverrides(next)
    }
  }, [layoutState?.frames])

  useEffect(() => {
    if (!layoutStateReady || size.width === 0 || size.height === 0) return
    if (view !== null) return
    const saved = parseStoredCanvasView(layoutState?.viewport)
    if (saved) {
      lastPersistedViewportRef.current = JSON.stringify({
        zoom: saved.zoom,
        pan: saved.pan,
      })
      viewRef.current = saved
      setView(saved)
      return
    }
    const initial = computeInitialViewport(boundsRef.current, size)
    viewRef.current = initial
    setView(initial)
  }, [layoutStateReady, layoutState?.viewport, view, size])

  useEffect(() => {
    if (!layoutStateReady || userNavigatedRef.current) return
    const saved = parseStoredCanvasView(layoutState?.viewport)
    if (!saved) return
    const serialized = JSON.stringify({ zoom: saved.zoom, pan: saved.pan })
    if (serialized === lastPersistedViewportRef.current) return
    lastPersistedViewportRef.current = serialized
    viewRef.current = saved
    setView(saved)
  }, [layoutStateReady, layoutState?.viewport])

  const invokePersist = useCallback(
    (patch: DesignCanvasLayoutPatch): Promise<void> | undefined => {
      if (!persistRef.current) return undefined
      try {
        const result = persistRef.current(patch)
        if (result && typeof result.then === 'function') return result
        return undefined
      } catch (error) {
        return Promise.reject(error)
      }
    },
    [],
  )

  const flushViewportPersist = useCallback(() => {
    const currentView = viewRef.current
    if (!currentView || !viewportDirtyRef.current || !persistRef.current) {
      return
    }
    const payload = {
      zoom: currentView.zoom,
      pan: { x: currentView.pan.x, y: currentView.pan.y },
    }
    const serialized = JSON.stringify(payload)
    if (serialized === lastPersistedViewportRef.current) {
      viewportDirtyRef.current = false
      return
    }
    const previousSerialized = lastPersistedViewportRef.current
    lastPersistedViewportRef.current = serialized
    viewportDirtyRef.current = false
    const pending = invokePersist({ viewport: payload })
    if (pending) {
      pending
        .then(() => {
          if (mountedRef.current) setLayoutError(null)
        })
        .catch(() => {
          lastPersistedViewportRef.current = previousSerialized
          viewportDirtyRef.current = true
          if (mountedRef.current) {
            setLayoutError(
              'Gagal menyimpan tampilan canvas. Perubahan akan dicoba kembali saat digeser.',
            )
          }
        })
    }
  }, [invokePersist])

  const applyView = useCallback((nextView: CanvasView, persist = true) => {
    userNavigatedRef.current = true
    if (persist) viewportDirtyRef.current = true
    viewRef.current = nextView
    setView(nextView)
  }, [])

  useEffect(() => {
    if (!view || !viewportDirtyRef.current) return
    window.clearTimeout(persistTimerRef.current)
    persistTimerRef.current = window.setTimeout(
      flushViewportPersist,
      VIEWPORT_PERSIST_DEBOUNCE_MS,
    )
    return () => window.clearTimeout(persistTimerRef.current)
  }, [view, flushViewportPersist])

  useEffect(() => {
    return () => {
      window.clearTimeout(persistTimerRef.current)
      flushViewportPersist()
    }
  }, [flushViewportPersist])

  useEffect(() => {
    const host = containerRef.current
    if (!host) return
    const handleWheel = (event: WheelEvent) => {
      if (isCanvasControlTarget(event.target)) return
      const current = viewRef.current
      if (!current) return
      const rect = host.getBoundingClientRect()
      const point = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      }
      const kind = classifyWheelGesture(event)
      event.preventDefault()
      event.stopPropagation()

      if (kind === 'zoom') {
        const delta =
          event.deltaMode === 0
            ? event.deltaY
            : normalizeWheelDelta(event.deltaY, event.deltaMode, rect.height)
        const factor = Math.exp(-delta * 0.0015)
        applyView(zoomAtPoint(current, point, current.zoom * factor))
      } else {
        const dx = normalizeWheelDelta(
          event.deltaX,
          event.deltaMode,
          rect.width,
        )
        const dy = normalizeWheelDelta(
          event.deltaY,
          event.deltaMode,
          rect.height,
        )
        applyView({
          zoom: current.zoom,
          pan: { x: current.pan.x - dx, y: current.pan.y - dy },
        })
      }
    }
    host.addEventListener('wheel', handleWheel, { passive: false })
    return () => host.removeEventListener('wheel', handleWheel)
  }, [applyView])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) return
      if (event.code === 'Space') {
        const target = event.target
        if (
          target instanceof HTMLElement &&
          target.closest('button, a, [role="dialog"], [role="alertdialog"]')
        ) {
          return
        }
        if (!event.repeat) {
          event.preventDefault()
          setSpacePan(true)
        }
        return
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const key = event.key.toLowerCase()
      if (key === 'v') setTool('select')
      else if (key === 'h') setTool('pan')
      else if (key === 'escape' && selectedRef.current) setSelection(null)
    }
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') setSpacePan(false)
    }
    const handleBlur = () => {
      setSpacePan(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
    window.addEventListener('blur', handleBlur)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
      window.removeEventListener('blur', handleBlur)
    }
  }, [setSelection])

  function capturePointer(event: ReactPointerEvent<HTMLDivElement>) {
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {}
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 && event.button !== 1) return
    if (isCanvasControlTarget(event.target)) return
    const current = viewRef.current
    if (!current) return

    const startClient = { x: event.clientX, y: event.clientY }
    if (panMode || event.button === 1) {
      panGestureRef.current = { startClient, startPan: { ...current.pan } }
      setPanning(true)
      capturePointer(event)
      return
    }

    const targetEl = event.target instanceof Element ? event.target : null
    const frameNode = targetEl?.closest('[data-frame-id]')
    const frameId =
      frameNode instanceof HTMLElement ? frameNode.dataset.frameId : undefined

    if (frameId && frameById.has(frameId)) {
      setSelection(frameId)
      const bound = boundsRef.current.find((entry) => entry.frameId === frameId)
      if (bound) {
        dragGestureRef.current = {
          frameId,
          startClient,
          origin: { x: bound.x, y: bound.y },
          moved: false,
        }
        capturePointer(event)
      }
      return
    }

    setSelection(null)
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const panGesture = panGestureRef.current
    if (panGesture) {
      const current = viewRef.current
      if (!current) return
      applyView({
        zoom: current.zoom,
        pan: {
          x: panGesture.startPan.x + (event.clientX - panGesture.startClient.x),
          y: panGesture.startPan.y + (event.clientY - panGesture.startClient.y),
        },
      })
      return
    }

    const drag = dragGestureRef.current
    const current = viewRef.current
    if (!drag || !current) return
    const delta = {
      x: event.clientX - drag.startClient.x,
      y: event.clientY - drag.startClient.y,
    }
    if (!drag.moved && Math.hypot(delta.x, delta.y) <= DRAG_THRESHOLD_PX) {
      return
    }
    drag.moved = true
    setDraggingId(drag.frameId)
    const canvasDelta = screenDeltaToCanvas(delta, current.zoom)
    const nextPoint: DesignPoint = {
      x: Math.round(drag.origin.x + canvasDelta.x),
      y: Math.round(drag.origin.y + canvasDelta.y),
    }
    dragPositionsRef.current = {
      ...dragPositionsRef.current,
      [drag.frameId]: nextPoint,
    }
    setDragPositions(dragPositionsRef.current)
  }

  function handlePointerEnd() {
    if (panGestureRef.current) {
      panGestureRef.current = null
      setPanning(false)
      return
    }
    const drag = dragGestureRef.current
    if (!drag) return
    dragGestureRef.current = null
    setDraggingId(null)
    const finalPosition = dragPositionsRef.current[drag.frameId]
    dragPositionsRef.current = {}
    setDragPositions({})
    if (drag.moved && finalPosition) {
      const frameId = drag.frameId
      const hadPreviousOverride = Object.hasOwn(
        positionOverridesRef.current,
        frameId,
      )
      const previousEntry = hadPreviousOverride
        ? positionOverridesRef.current[frameId]
        : undefined
      const seq = (framePersistSeqRef.current[frameId] ?? 0) + 1
      framePersistSeqRef.current[frameId] = seq
      const nextOverrides = {
        ...positionOverridesRef.current,
        [frameId]: finalPosition,
      }
      positionOverridesRef.current = nextOverrides
      setPositionOverrides(nextOverrides)
      setLayoutError(null)
      const pending = invokePersist({
        frames: { [frameId]: { position: finalPosition } },
      })
      if (pending) {
        pending.catch(() => {
          if (framePersistSeqRef.current[frameId] !== seq) return
          const restored = { ...positionOverridesRef.current }
          if (previousEntry) {
            restored[frameId] = previousEntry
          } else {
            delete restored[frameId]
          }
          positionOverridesRef.current = restored
          if (mountedRef.current) {
            setPositionOverrides(restored)
            setLayoutError(
              'Gagal menyimpan posisi frame. Perubahan dikembalikan.',
            )
          }
        })
      }
    }
  }

  function handlePointerCancel() {
    panGestureRef.current = null
    dragGestureRef.current = null
    dragPositionsRef.current = {}
    setPanning(false)
    setDraggingId(null)
    setDragPositions({})
  }

  const zoomAtCenter = useCallback(
    (nextZoom: number) => {
      const current = viewRef.current
      const currentSize = sizeRef.current
      if (!current) return
      const center = {
        x: currentSize.width / 2,
        y: currentSize.height / 2,
      }
      applyView(zoomAtPoint(current, center, clampZoom(nextZoom)))
    },
    [applyView],
  )

  const handleFitView = useCallback(() => {
    const currentSize = sizeRef.current
    if (currentSize.width === 0 || currentSize.height === 0) return
    applyView(computeFitView(boundsRef.current, currentSize))
  }, [applyView])

  const handleArrangeFrames = useCallback(() => {
    const positions = computeInitialPositions(frames)
    const nextOverrides: Record<string, DesignPoint> = {}
    const framePatch: Record<string, { position: DesignPoint }> = {}
    for (const frame of frames) {
      const position = positions.get(frame.id)
      if (!position) continue
      nextOverrides[frame.id] = position
      framePatch[frame.id] = { position }
    }
    if (Object.keys(framePatch).length === 0) return
    const previousOverrides = positionOverridesRef.current
    const previousView = viewRef.current
    const previousSerialized = lastPersistedViewportRef.current
    const previousViewportDirty = viewportDirtyRef.current
    const arrangeSeq = arrangePersistSeqRef.current + 1
    arrangePersistSeqRef.current = arrangeSeq
    const arrangeFrameSeqs: Record<string, number> = {}
    for (const frameId of Object.keys(framePatch)) {
      const seq = (framePersistSeqRef.current[frameId] ?? 0) + 1
      framePersistSeqRef.current[frameId] = seq
      arrangeFrameSeqs[frameId] = seq
    }
    positionOverridesRef.current = nextOverrides
    setPositionOverrides(nextOverrides)
    const arrangedBounds = resolveFrameBounds(frames, positions)
    const nextView = computeArrangeView(
      arrangedBounds,
      sizeRef.current,
      selectedRef.current,
    )
    applyView(nextView, false)
    const viewportPayload = {
      zoom: nextView.zoom,
      pan: { x: nextView.pan.x, y: nextView.pan.y },
    }
    lastPersistedViewportRef.current = JSON.stringify(viewportPayload)
    viewportDirtyRef.current = false
    setLayoutError(null)
    const pending = invokePersist({
      frames: framePatch,
      viewport: viewportPayload,
    })
    if (pending) {
      pending.catch(() => {
        if (arrangePersistSeqRef.current !== arrangeSeq) return
        const restored = { ...positionOverridesRef.current }
        for (const frameId of Object.keys(framePatch)) {
          if (
            framePersistSeqRef.current[frameId] !== arrangeFrameSeqs[frameId]
          ) {
            continue
          }
          if (Object.hasOwn(previousOverrides, frameId)) {
            restored[frameId] = previousOverrides[frameId]
          } else {
            delete restored[frameId]
          }
        }
        positionOverridesRef.current = restored
        if (viewRef.current === nextView) {
          lastPersistedViewportRef.current = previousSerialized
          viewportDirtyRef.current = previousViewportDirty
          if (previousView) {
            viewRef.current = previousView
            if (mountedRef.current) setView(previousView)
          }
        }
        if (mountedRef.current) {
          setPositionOverrides(restored)
          setLayoutError(
            'Gagal menyimpan susunan frame. Perubahan dikembalikan.',
          )
        }
      })
    }
  }, [applyView, frames, invokePersist])

  const activeZoom = view?.zoom ?? 1

  return (
    <div
      ref={containerRef}
      data-testid="design-canvas-surface"
      data-tool-mode={panMode ? 'pan' : tool}
      data-selected-frame-id={selectedFrameId ?? ''}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerCancel}
      className={`relative h-full min-h-0 w-full touch-none overflow-hidden bg-paper ${
        panMode ? (panning ? 'cursor-grabbing' : 'cursor-grab') : ''
      }`}
    >
      <DesignDotGrid
        viewport={
          view ? { x: view.pan.x, y: view.pan.y, zoom: view.zoom } : null
        }
      />

      <div
        data-testid="design-canvas-world"
        className="absolute top-0 left-0 origin-top-left"
        style={
          view
            ? {
                transform: `translate(${view.pan.x}px, ${view.pan.y}px) scale(${view.zoom})`,
              }
            : { visibility: 'hidden' }
        }
      >
        {bounds.map((bound) => {
          const frame = frameById.get(bound.frameId)
          if (!frame) return null
          const dragPos = dragPositions[bound.frameId]
          const renderedBound: FrameBounds = dragPos
            ? { ...bound, x: dragPos.x, y: dragPos.y }
            : bound
          return (
            <DesignFrame
              key={frame.id}
              frame={frame}
              bounds={renderedBound}
              selected={selectedFrameId === frame.id}
              dragging={draggingId === frame.id}
              panMode={panMode}
            />
          )
        })}
      </div>

      {view ? (
        <div className="pointer-events-none absolute inset-0 z-10">
          {bounds.map((bound) => {
            const frame = frameById.get(bound.frameId)
            if (!frame) return null
            const dragPos = dragPositions[bound.frameId]
            const renderedBound: FrameBounds = dragPos
              ? { ...bound, x: dragPos.x, y: dragPos.y }
              : bound
            return (
              <DesignFrameScreenOverlay
                key={frame.id}
                frame={frame}
                bound={renderedBound}
                view={view}
                viewportSize={size}
                selected={selectedFrameId === frame.id}
                panMode={panMode}
                headerScale={headerScaleForZoom(view.zoom)}
                onSelect={() => setSelection(frame.id)}
              />
            )
          })}
        </div>
      ) : null}

      {layoutError ? (
        <div
          role="alert"
          data-testid="design-layout-error"
          onPointerDown={(event) => event.stopPropagation()}
          className="absolute top-3 left-1/2 z-30 flex max-w-[calc(100%-24px)] -translate-x-1/2 items-center gap-2 rounded-lg border border-coral/30 bg-pure-white px-3 py-2 text-[12px] text-ink shadow-[0_2px_10px_rgba(0,0,0,0.06)]"
        >
          <span className="min-w-0 text-coral">{layoutError}</span>
          <button
            type="button"
            aria-label="Tutup pesan kesalahan"
            onClick={() => setLayoutError(null)}
            className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-medium text-stone hover:bg-ink/5 hover:text-ink"
          >
            Tutup
          </button>
        </div>
      ) : null}

      <div className="pointer-events-none absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-1/2 z-20 w-max max-w-[calc(100%-24px)] -translate-x-1/2">
        <div className="pointer-events-auto">
          <DesignCanvasToolbar
            tool={panMode ? 'pan' : tool}
            zoom={activeZoom}
            onToolChange={setTool}
            onArrange={handleArrangeFrames}
            onZoomIn={() => zoomAtCenter(activeZoom * ZOOM_STEP_FACTOR)}
            onZoomOut={() => zoomAtCenter(activeZoom / ZOOM_STEP_FACTOR)}
            onFitView={handleFitView}
          />
        </div>
      </div>
    </div>
  )
}

export type DesignCanvasPreviewProps = {
  artifactId: string
  versionId: string
  layoutState?: DesignCanvasLayoutState | null
  layoutStateReady?: boolean
  onPersistLayout?: DesignCanvasPersistHandler
  onSelectedFrameChange?: (frameId: string | null) => void
}

export default function DesignCanvasPreview({
  artifactId,
  versionId,
  layoutState,
  layoutStateReady = true,
  onPersistLayout,
  onSelectedFrameChange,
}: DesignCanvasPreviewProps) {
  const {
    document: designDoc,
    isPending,
    error,
    refetch,
  } = useDesignCanvasDocument({ artifactId, versionId })

  if (isPending || (!error && designDoc && !layoutStateReady)) {
    return (
      <div
        role="status"
        data-testid="design-canvas-loading"
        className="flex h-full w-full items-center justify-center bg-paper p-6"
      >
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="h-44 w-72 animate-pulse rounded-lg border border-hairline bg-pure-white" />
          <p className="text-[13px] text-stone">Memuat Design Canvas…</p>
        </div>
      </div>
    )
  }

  if (error || !designDoc) {
    return (
      <div
        role="alert"
        data-testid="design-canvas-error"
        className="flex h-full w-full flex-col items-center justify-center gap-3 bg-paper p-6 text-center"
      >
        <p className="max-w-sm text-[13px] text-ink">
          {error ?? 'Design Canvas tidak tersedia.'}
        </p>
        <button
          type="button"
          data-testid="design-canvas-retry"
          onClick={refetch}
          className="inline-flex h-8 items-center rounded-md border border-hairline bg-pure-white px-3 text-[13px] font-medium text-ink transition-colors hover:bg-ink/5"
        >
          Coba lagi
        </button>
      </div>
    )
  }

  return (
    <DesignCanvasSurface
      key={`${artifactId}:${versionId}`}
      document={designDoc}
      layoutState={layoutState}
      layoutStateReady={layoutStateReady}
      onPersistLayout={onPersistLayout}
      onSelectedFrameChange={onSelectedFrameChange}
    />
  )
}
