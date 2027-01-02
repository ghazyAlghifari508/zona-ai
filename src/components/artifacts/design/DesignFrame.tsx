import { AlertTriangle, Monitor, Smartphone, Tablet } from 'lucide-react'
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  type CanvasSize,
  type CanvasView,
  DESIGN_FRAME_HEADER_PX,
  deviceForDimensions,
  type FrameBounds,
  screenRectForFrame,
  screenRectIntersectsViewport,
} from '@/lib/design/canvas-layout'
import type { DesignFrame as DesignFrameData } from '@/lib/design/contracts'
import {
  applyInlineText,
  initBridgeMessage,
  prepareEditableFrame,
  readBridgeMessage,
  readPortRequest,
} from '@/lib/design/editing-bridge'
import { prepareFrameHtmlForDisplay } from '@/lib/design/frame-document'

const DEVICE_ICONS = {
  desktop: Monitor,
  tablet: Tablet,
  mobile: Smartphone,
} as const

export type DesignFrameProps = {
  frame: DesignFrameData
  bounds: FrameBounds
  selected: boolean
  dragging: boolean
  panMode: boolean
  editing?: boolean
  editVersionId?: string
  processing?: boolean
  onInlineEdit?: (id: string, baseHtml: string, html: string) => void
  onEditingSelect?: (id: string) => void
  onEditingError?: (message: string) => void
}

function sameFrameProps(
  prev: DesignFrameProps,
  next: DesignFrameProps,
): boolean {
  return (
    prev.frame.id === next.frame.id &&
    prev.frame.name === next.frame.name &&
    prev.frame.html === next.frame.html &&
    prev.frame.width === next.frame.width &&
    prev.frame.height === next.frame.height &&
    prev.bounds.x === next.bounds.x &&
    prev.bounds.y === next.bounds.y &&
    prev.bounds.width === next.bounds.width &&
    prev.bounds.height === next.bounds.height &&
    prev.selected === next.selected &&
    prev.dragging === next.dragging &&
    prev.panMode === next.panMode &&
    prev.editing === next.editing &&
    (!(prev.editing || next.editing) ||
      prev.editVersionId === next.editVersionId) &&
    prev.processing === next.processing &&
    prev.onInlineEdit === next.onInlineEdit &&
    prev.onEditingSelect === next.onEditingSelect &&
    prev.onEditingError === next.onEditingError
  )
}

export const DesignFrame = memo(function DesignFrame({
  frame,
  bounds,
  selected,
  dragging,
  panMode,
  editing,
  editVersionId,
  processing,
  onInlineEdit,
  onEditingSelect,
  onEditingError,
}: DesignFrameProps) {
  const contentHeight = Math.max(1, bounds.height - DESIGN_FRAME_HEADER_PX)
  const displayHtml = useMemo(
    () => prepareFrameHtmlForDisplay(frame.html),
    [frame.html],
  )
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const bridge = useMemo(() => {
    if (!editing || !editVersionId) return null
    try {
      const channel = crypto.randomUUID()
      return { channel, html: prepareEditableFrame(frame.html, channel) }
    } catch {
      return null
    }
  }, [editing, frame.html, editVersionId])
  const [readyChannel, setReadyChannel] = useState<string | null>(null)
  const readyRef = useRef<string | null>(null)
  const portRef = useRef<MessagePort | null>(null)
  useLayoutEffect(() => {
    if (!editing) return
    if (!bridge) {
      onEditingError?.('Sumber frame tidak dapat diedit dengan aman.')
      return
    }
    const timeout = window.setTimeout(() => {
      if (readyRef.current !== bridge.channel)
        onEditingError?.(
          'Koneksi editor teks belum siap. Pilih ulang Text Tool.',
        )
    }, 8000)
    const handshake = () => {
      const frameWindow = iframeRef.current?.contentWindow
      if (!frameWindow) return
      const channel = new MessageChannel()
      channel.port1.onmessage = (message: MessageEvent) => {
        const payload = readBridgeMessage(message)
        if (!payload) return
        if (payload.type === 'design-text-ready') {
          window.clearTimeout(timeout)
          readyRef.current = bridge.channel
          setReadyChannel(bridge.channel)
        }
        if (payload.type === 'design-text-select') onEditingSelect?.(frame.id)
        if (payload.type === 'design-text-edit') {
          try {
            onInlineEdit?.(
              frame.id,
              frame.html,
              applyInlineText(frame.html, payload.elementId, payload.text),
            )
          } catch (error) {
            onEditingError?.(
              error instanceof Error ? error.message : 'Edit teks gagal.',
            )
          }
        }
      }
      portRef.current?.close()
      portRef.current = channel.port1
      // A transferred port cannot be resent, so every request gets a fresh pair.
      frameWindow.postMessage(initBridgeMessage(bridge.channel), '*', [
        channel.port2,
      ])
    }
    const receive = (event: MessageEvent) => {
      if (readPortRequest(event, bridge.channel)) handshake()
    }
    window.addEventListener('message', receive)
    // The frame may mount late or re-render, so keep offering a port until one
    // handshake completes and pointer events are handed back to the iframe.
    const retry = window.setInterval(() => {
      if (readyRef.current !== bridge.channel) handshake()
    }, 400)
    return () => {
      window.clearTimeout(timeout)
      window.clearInterval(retry)
      window.removeEventListener('message', receive)
      portRef.current?.close()
      portRef.current = null
      readyRef.current = null
    }
  }, [
    bridge,
    editing,
    frame.id,
    frame.html,
    onInlineEdit,
    onEditingSelect,
    onEditingError,
  ])
  const hasDocument = displayHtml.trim().length > 0

  return (
    <article
      data-testid="design-frame"
      data-frame-id={frame.id}
      aria-label={`Frame ${frame.name} (${frame.width}x${frame.height})`}
      className="absolute select-none"
      style={{
        left: bounds.x,
        top: bounds.y,
        width: bounds.width,
        zIndex: dragging ? 40 : selected ? 30 : 10,
      }}
    >
      <div
        className={`relative overflow-hidden rounded-[8px] border bg-white ${
          selected
            ? 'border-notion-blue outline-2 outline-offset-2 outline-notion-blue'
            : 'border-hairline-strong'
        }`}
        style={{
          width: bounds.width,
          height: contentHeight,
          marginTop: DESIGN_FRAME_HEADER_PX,
        }}
      >
        {hasDocument ? (
          <iframe
            title={frame.name}
            ref={iframeRef}
            sandbox={bridge ? 'allow-scripts' : ''}
            referrerPolicy="no-referrer"
            srcDoc={bridge?.html ?? displayHtml}
            data-testid="design-frame-iframe"
            className={`absolute inset-0 block border-0 bg-white ${bridge && readyChannel === bridge.channel && !panMode ? 'pointer-events-auto' : 'pointer-events-none'}`}
            style={{ width: bounds.width, height: contentHeight }}
          />
        ) : (
          <div
            role="status"
            data-testid="design-frame-fallback"
            className="flex h-full w-full flex-col items-center justify-center gap-2 bg-paper px-6 text-center"
          >
            <AlertTriangle
              size={18}
              className="text-coral"
              aria-hidden="true"
            />
            <p className="text-[13px] font-medium text-ink">
              Pratinjau tidak tersedia
            </p>
            <p className="max-w-[280px] text-[12px] text-stone">
              HTML untuk frame “{frame.name}” kosong atau tidak dapat dimuat.
            </p>
          </div>
        )}
        {processing && (
          <div
            role="status"
            className="pointer-events-none absolute top-3 right-3 rounded-md border border-hairline bg-pure-white px-3 py-1.5 text-sm text-ink"
          >
            Memproses frame...
          </div>
        )}
        {(!bridge || readyChannel !== bridge.channel || panMode) && (
          <div
            data-frame-hit-area={frame.id}
            data-canvas-gesture-surface=""
            className={`absolute inset-0 ${panMode ? 'cursor-grab' : dragging ? 'cursor-grabbing' : 'cursor-default'}`}
          />
        )}
      </div>
    </article>
  )
}, sameFrameProps)

export type DesignFrameScreenOverlayProps = {
  frame: DesignFrameData
  bound: FrameBounds
  view: CanvasView
  viewportSize: CanvasSize
  selected: boolean
  panMode: boolean
  headerScale: number
  onSelect: () => void
}

export function DesignFrameScreenOverlay({
  frame,
  bound,
  view,
  viewportSize,
  selected,
  panMode,
  headerScale,
  onSelect,
}: DesignFrameScreenOverlayProps) {
  const rect = screenRectForFrame(bound, view)
  if (!screenRectIntersectsViewport(rect, viewportSize)) return null

  const device = frame.device ?? deviceForDimensions(frame.width, frame.height)
  const DeviceIcon = DEVICE_ICONS[device]
  const surfaceTop = rect.y + DESIGN_FRAME_HEADER_PX * view.zoom

  return (
    <div
      data-frame-overlay={frame.id}
      data-frame-id={frame.id}
      className="pointer-events-none absolute"
      style={{ left: rect.x, top: surfaceTop, width: rect.width, height: 0 }}
    >
      <div
        data-frame-header={frame.id}
        className="absolute bottom-0 left-0 flex h-7 items-center gap-1.5 px-0.5"
        style={{
          width: Math.max(120, rect.width / headerScale),
          transform: `scale(${headerScale})`,
          transformOrigin: '0 100%',
        }}
      >
        <button
          type="button"
          data-frame-id={frame.id}
          data-canvas-gesture-surface=""
          data-testid={`design-frame-label-${frame.id}`}
          aria-label={`Pilih frame ${frame.name} (${frame.width}×${frame.height})`}
          aria-pressed={selected}
          title={`${frame.name} · ${frame.width}×${frame.height}`}
          onClick={(event) => {
            if (panMode) return
            event.stopPropagation()
            onSelect()
          }}
          className={`pointer-events-auto flex max-w-full min-w-0 items-center gap-1.5 rounded px-1 py-0.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-notion-blue ${
            panMode
              ? 'cursor-grab text-stone'
              : selected
                ? 'cursor-grab text-notion-blue'
                : 'cursor-grab text-ink hover:text-notion-blue'
          }`}
        >
          <DeviceIcon
            size={12}
            strokeWidth={1.75}
            className="shrink-0 opacity-75"
            aria-hidden="true"
          />
          <span className="truncate text-[12px] font-medium leading-none">
            {frame.name}
          </span>
          <span
            data-testid={`design-frame-dims-${frame.id}`}
            className="shrink-0 text-[11px] font-normal leading-none tabular-nums text-stone"
          >
            {`${frame.width}×${frame.height}`}
          </span>
        </button>
      </div>
    </div>
  )
}
