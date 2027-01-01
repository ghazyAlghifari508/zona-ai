import {
  Hand,
  LayoutGrid,
  Maximize2,
  Minus,
  MousePointer2,
  Plus,
  Type,
} from 'lucide-react'
import {
  DESIGN_CANVAS_MAX_ZOOM,
  DESIGN_CANVAS_MIN_ZOOM,
} from '@/lib/design/canvas-layout'

export type DesignCanvasTool = 'select' | 'pan' | 'text'

export type DesignCanvasToolbarProps = {
  tool: DesignCanvasTool
  zoom: number
  onToolChange: (tool: DesignCanvasTool) => void
  onArrange: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onFitView: () => void
  textEnabled?: boolean
  editingSupported?: boolean
}

const ICON_BTN_BASE =
  'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone transition-colors duration-150 hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-notion-blue disabled:cursor-not-allowed disabled:opacity-40'

export function DesignCanvasToolbar({
  tool,
  zoom,
  onToolChange,
  onArrange,
  onZoomIn,
  onZoomOut,
  onFitView,
  textEnabled = false,
  editingSupported = false,
}: DesignCanvasToolbarProps) {
  const zoomPercent = Math.round(zoom * 100)
  const atMinZoom = zoom <= DESIGN_CANVAS_MIN_ZOOM + 0.001
  const atMaxZoom = zoom >= DESIGN_CANVAS_MAX_ZOOM - 0.001

  return (
    <div
      role="toolbar"
      aria-label="Kontrol canvas"
      data-testid="design-canvas-toolbar"
      onPointerDown={(event) => event.stopPropagation()}
      className="flex flex-nowrap items-center gap-0.5 rounded-xl border border-hairline bg-pure-white px-1.5 py-1 shadow-[0_2px_10px_rgba(0,0,0,0.06)]"
    >
      <button
        type="button"
        aria-label="Select tool"
        title="Pilih dan geser frame (V)"
        aria-pressed={tool === 'select'}
        data-testid="design-tool-select"
        onClick={() => onToolChange('select')}
        className={`${ICON_BTN_BASE} ${
          tool === 'select'
            ? 'bg-sky-tint text-notion-blue hover:bg-sky-tint hover:text-notion-blue'
            : ''
        }`}
      >
        <MousePointer2 size={15} strokeWidth={1.75} aria-hidden="true" />
      </button>

      <button
        type="button"
        aria-label="Pan tool"
        title="Geser canvas (H atau tahan Space)"
        aria-pressed={tool === 'pan'}
        data-testid="design-tool-pan"
        onClick={() => onToolChange('pan')}
        className={`${ICON_BTN_BASE} ${
          tool === 'pan'
            ? 'bg-sky-tint text-notion-blue hover:bg-sky-tint hover:text-notion-blue'
            : ''
        }`}
      >
        <Hand size={15} strokeWidth={1.75} aria-hidden="true" />
      </button>

      {(textEnabled || editingSupported) && (
        <button
          type="button"
          aria-label="Text tool"
          disabled={!textEnabled}
          title="Edit teks (T)"
          aria-pressed={tool === 'text'}
          onClick={() => onToolChange('text')}
          className={`${ICON_BTN_BASE} ${tool === 'text' ? 'bg-sky-tint text-notion-blue' : ''}`}
        >
          <Type size={15} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        aria-label="Arrange frames"
        title="Rapikan posisi frame"
        data-testid="design-tool-arrange"
        onClick={onArrange}
        className={ICON_BTN_BASE}
      >
        <LayoutGrid size={15} strokeWidth={1.75} aria-hidden="true" />
      </button>

      <div
        aria-hidden="true"
        className="mx-1 h-4 w-px shrink-0 bg-hairline-strong"
      />

      <button
        type="button"
        aria-label="Zoom out"
        title="Perkecil"
        data-testid="design-zoom-out"
        disabled={atMinZoom}
        onClick={onZoomOut}
        className={ICON_BTN_BASE}
      >
        <Minus size={15} strokeWidth={1.75} aria-hidden="true" />
      </button>

      <span
        data-testid="design-zoom-percent"
        aria-live="polite"
        className="min-w-[44px] shrink-0 select-none text-center text-[12px] font-medium tabular-nums text-ink"
      >
        {`${zoomPercent}%`}
      </span>

      <button
        type="button"
        aria-label="Zoom in"
        title="Perbesar"
        data-testid="design-zoom-in"
        disabled={atMaxZoom}
        onClick={onZoomIn}
        className={ICON_BTN_BASE}
      >
        <Plus size={15} strokeWidth={1.75} aria-hidden="true" />
      </button>

      <button
        type="button"
        aria-label="Fit view"
        title="Tampilkan semua frame"
        data-testid="design-zoom-fit"
        onClick={onFitView}
        className={ICON_BTN_BASE}
      >
        <Maximize2 size={14} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  )
}
