import { Maximize2, Minus, Plus, RotateCcw, Scan, X } from 'lucide-react'
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import {
  computeFitScale,
  getPresentationPolicy,
  getViewerContentWidth,
  type PresentationPolicy,
  VIEWER_ZOOM,
} from '@/lib/generative-ui/presentation'
import type {
  GenerativeUiPreviewViewport,
  GenerativeUiSpec,
} from '@/lib/generative-ui/schema'
import type { VisualizationSpec } from '@/lib/generative-ui/visual-schema'
import { cn } from '@/lib/utils'
import { PresentationProvider } from './presentation-context'

/** Matches the `p-3` padding of the expanded scroll area, both sides. */
const VIEWPORT_PADDING = 24
const MAX_UI_CONTENT_WIDTH = 960
const UNMEASURED_FRAME = { width: 0, height: 0, contentHeight: 0 }

/** Point of the visual under the viewport centre, as fractions of its box. */
type ZoomAnchor = { x: number; y: number }

function readCenterAnchor(
  viewport: HTMLElement,
  visual: HTMLElement,
): ZoomAnchor {
  const view = viewport.getBoundingClientRect()
  const box = visual.getBoundingClientRect()
  return {
    x: (view.left + view.width / 2 - box.left) / (box.width || 1),
    y: (view.top + view.height / 2 - box.top) / (box.height || 1),
  }
}

function restoreCenterAnchor(
  viewport: HTMLElement,
  visual: HTMLElement,
  anchor: ZoomAnchor,
) {
  const view = viewport.getBoundingClientRect()
  const box = visual.getBoundingClientRect()
  viewport.scrollLeft +=
    box.left + anchor.x * box.width - (view.left + view.width / 2)
  viewport.scrollTop +=
    box.top + anchor.y * box.height - (view.top + view.height / 2)
}

const TOOL_BUTTON_CLASS =
  'inline-flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-md text-stone transition-colors hover:bg-ink/5 hover:text-ink disabled:pointer-events-none disabled:opacity-40 sm:h-8 sm:w-8'
const TOOL_ICON = { size: 16, strokeWidth: 1.75, 'aria-hidden': true } as const

/**
 * Where reading begins: top left, or top centre for a top-down diagram whose
 * root sits in the middle. A visual that fits is centred by layout instead.
 */
function scrollToStart(viewport: HTMLElement, centred: boolean) {
  viewport.scrollTop = 0
  viewport.scrollLeft = centred
    ? (viewport.scrollWidth - viewport.clientWidth) / 2
    : 0
}

const VIEWPORT_OPTIONS: Array<{
  value: 'desktop' | 'tablet' | 'mobile'
  label: string
}> = [
  { value: 'desktop', label: 'Desktop' },
  { value: 'tablet', label: 'Tablet' },
  { value: 'mobile', label: 'Mobile' },
]

function fallbackPolicy(): PresentationPolicy {
  return {
    mode: 'inline',
    threshold: 520,
    canExpand: false,
    zoomable: false,
    viewportSelectable: false,
    title: 'visualization',
    complexity: 0,
  }
}

function focusableElements(panel: HTMLElement): HTMLElement[] {
  const selector =
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  return Array.from(panel.querySelectorAll<HTMLElement>(selector)).filter(
    (element) => element.getClientRects().length > 0,
  )
}

export function ExpandableVisualization({
  kind,
  spec,
  modelLabel,
  children,
}: {
  kind: 'ui' | 'visual'
  spec: GenerativeUiSpec | VisualizationSpec
  modelLabel?: string
  children: ReactNode
}) {
  const wrapperRef = useRef<HTMLDivElement | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  // Set by a zoom step; fit and reset start from the top instead.
  const anchorRef = useRef<ZoomAnchor | null>(null)
  const [width, setWidth] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const [zoom, setZoom] = useState<number | 'fit'>('fit')
  const [frame, setFrame] = useState(UNMEASURED_FRAME)
  const [viewportOverride, setViewportOverride] = useState<
    GenerativeUiPreviewViewport | undefined
  >(undefined)
  const [inlineHeight, setInlineHeight] = useState<number | null>(null)
  const [host, setHost] = useState<HTMLDivElement | null>(null)

  useEffect(() => {
    if (typeof document === 'undefined') return
    const element = document.createElement('div')
    element.dataset.visualizationHost = 'true'
    wrapperRef.current?.appendChild(element)
    setHost(element)
    return () => {
      element.remove()
    }
  }, [])

  useEffect(() => {
    if (!host || typeof document === 'undefined') return
    const target = expanded ? document.body : wrapperRef.current
    if (target && host.parentElement !== target) target.appendChild(host)
  }, [expanded, host])

  useEffect(() => {
    const element = wrapperRef.current
    if (!element) return
    const measure = () => {
      const measured = Math.round(element.getBoundingClientRect().width)
      setWidth((current) =>
        Math.abs(current - measured) < 1 ? current : measured,
      )
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const policy =
    kind === 'ui' && 'root' in spec
      ? getPresentationPolicy({ kind: 'ui', spec, width })
      : kind === 'visual' && 'kind' in spec
        ? getPresentationPolicy({ kind: 'visual', spec, width })
        : fallbackPolicy()

  const open = () => {
    const wrapper = wrapperRef.current
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    if (wrapper) {
      const height = Math.round(wrapper.getBoundingClientRect().height)
      setInlineHeight(height > 0 ? height : null)
    }
    setExpanded(true)
  }

  const close = () => {
    setExpanded(false)
    setZoom('fit')
    anchorRef.current = null
    setFrame(UNMEASURED_FRAME)
    setViewportOverride(undefined)
  }

  // Fixed-geometry visuals are scaled to fit; UI specs reflow in their width.
  const fixedWidth = useMemo(
    () =>
      kind === 'visual' && 'kind' in spec ? getViewerContentWidth(spec) : null,
    [kind, spec],
  )
  const scale =
    zoom !== 'fit'
      ? zoom
      : fixedWidth === null
        ? 1
        : computeFitScale({
            availableWidth: frame.width,
            availableHeight: frame.height,
            contentWidth: fixedWidth,
            contentHeight: frame.contentHeight,
          })
  const contentWidth =
    fixedWidth ??
    (frame.width > 0
      ? policy.viewportSelectable
        ? frame.width
        : Math.min(frame.width, MAX_UI_CONTENT_WIDTH)
      : '100%')
  const startsCentred =
    'kind' in spec && spec.kind === 'diagram' && spec.diagram.direction === 'TB'

  // Runs after the effect that moves the host into the body.
  useEffect(() => {
    const viewport = viewportRef.current
    const content = contentRef.current
    if (!expanded || !host || !viewport || !content) return
    const measure = () => {
      const next = {
        width: viewport.clientWidth - VIEWPORT_PADDING,
        height: viewport.clientHeight - VIEWPORT_PADDING,
        // Layout height, unaffected by the zoom applied to the parent.
        contentHeight: content.offsetHeight,
      }
      setFrame((current) =>
        current.width === next.width &&
        current.height === next.height &&
        current.contentHeight === next.contentHeight
          ? current
          : next,
      )
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(viewport)
    observer.observe(content)
    return () => observer.disconnect()
  }, [expanded, host])

  const appliedScaleRef = useRef(scale)
  useLayoutEffect(() => {
    const viewport = viewportRef.current
    const visual = contentRef.current
    const rescaled = appliedScaleRef.current !== scale
    appliedScaleRef.current = scale
    if (!expanded || !viewport || !visual) return
    const anchor = anchorRef.current
    if (!anchor) scrollToStart(viewport, startsCentred)
    else if (rescaled) restoreCenterAnchor(viewport, visual, anchor)
  }, [scale, expanded, startsCentred])

  useEffect(() => {
    if (expanded) {
      panelRef.current?.focus()
      return
    }
    if (previousFocusRef.current) {
      previousFocusRef.current.focus()
      previousFocusRef.current = null
    }
  }, [expanded])

  useEffect(() => {
    if (!expanded) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [expanded])

  const handlePanelKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!expanded) return
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
      return
    }
    if (event.key !== 'Tab' || !panelRef.current) return
    const focusable = focusableElements(panelRef.current)
    if (focusable.length === 0) {
      event.preventDefault()
      return
    }
    const first = focusable[0]
    const last = focusable[focusable.length - 1]
    if (!first || !last) return
    if (
      event.shiftKey &&
      (document.activeElement === first ||
        document.activeElement === panelRef.current)
    ) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const zoomBy = (delta: number) => {
    if (viewportRef.current && contentRef.current) {
      anchorRef.current = readCenterAnchor(
        viewportRef.current,
        contentRef.current,
      )
    }
    setZoom(Math.min(VIEWER_ZOOM.max, Math.max(VIEWER_ZOOM.min, scale + delta)))
  }

  const showFromStart = (next: number | 'fit') => {
    anchorRef.current = null
    setZoom(next)
    if (viewportRef.current) {
      scrollToStart(viewportRef.current, startsCentred)
    }
  }

  const mode = expanded ? 'expanded' : policy.mode

  const panel = (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: expanded panel is a modal dialog; inline panel ignores keys */}
      {/* biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-modal applies only to the expanded dialog role */}
      <div
        ref={panelRef}
        role={expanded ? 'dialog' : 'group'}
        {...(expanded ? { 'aria-modal': true } : {})}
        aria-label={
          expanded ? `Tampilan diperbesar ${policy.title}` : policy.title
        }
        tabIndex={expanded ? -1 : undefined}
        onKeyDown={handlePanelKeyDown}
        className={cn(
          'min-w-0',
          // The dialog itself takes focus on open; its controls show the ring.
          expanded
            ? 'visualization-dialog fixed inset-2 z-50 flex min-h-0 flex-col overflow-hidden rounded-xl border border-hairline-strong bg-pure-white focus-visible:outline-hidden sm:inset-6'
            : undefined,
        )}
      >
        {expanded ? (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-hairline px-3 py-1.5">
            <div className="flex min-w-0 flex-1 basis-40 flex-col">
              <span className="min-w-0 truncate text-[13px] font-medium text-ink">
                {policy.title}
              </span>
              {modelLabel ? (
                <span className="min-w-0 truncate text-[11px] text-stone">
                  Dari {modelLabel}
                </span>
              ) : null}
            </div>
            <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-0.5">
              {policy.viewportSelectable
                ? VIEWPORT_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={viewportOverride === option.value}
                      onClick={() => setViewportOverride(option.value)}
                      className={cn(
                        'h-8 cursor-pointer rounded-md px-2 text-[12px] transition-colors',
                        viewportOverride === option.value
                          ? 'bg-ink/10 font-medium text-ink'
                          : 'text-stone hover:bg-ink/5 hover:text-ink',
                      )}
                    >
                      {option.label}
                    </button>
                  ))
                : null}
              {policy.zoomable ? (
                <>
                  <button
                    type="button"
                    onClick={() => zoomBy(-VIEWER_ZOOM.step)}
                    disabled={scale <= VIEWER_ZOOM.min}
                    aria-label="Perkecil"
                    title="Perkecil"
                    className={TOOL_BUTTON_CLASS}
                  >
                    <Minus {...TOOL_ICON} />
                  </button>
                  <span className="min-w-11 text-center text-[12px] tabular-nums text-stone">
                    {Math.round(scale * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => zoomBy(VIEWER_ZOOM.step)}
                    disabled={scale >= VIEWER_ZOOM.max}
                    aria-label="Perbesar"
                    title="Perbesar"
                    className={TOOL_BUTTON_CLASS}
                  >
                    <Plus {...TOOL_ICON} />
                  </button>
                  <span
                    aria-hidden="true"
                    className="mx-1 h-4 w-px bg-hairline"
                  />
                  {fixedWidth !== null ? (
                    <button
                      type="button"
                      onClick={() => showFromStart('fit')}
                      aria-label="Sesuaikan ke layar"
                      title="Sesuaikan ke layar"
                      className={TOOL_BUTTON_CLASS}
                    >
                      <Scan {...TOOL_ICON} />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => showFromStart(1)}
                    aria-label="Reset zoom"
                    title="Ukuran asli (100%)"
                    className={TOOL_BUTTON_CLASS}
                  >
                    <RotateCcw {...TOOL_ICON} />
                  </button>
                  <span
                    aria-hidden="true"
                    className="mx-1 h-4 w-px bg-hairline"
                  />
                </>
              ) : null}
              <button
                type="button"
                onClick={close}
                aria-label="Tutup"
                title="Tutup"
                className={TOOL_BUTTON_CLASS}
              >
                <X {...TOOL_ICON} />
              </button>
            </div>
          </div>
        ) : null}
        {policy.canExpand ? (
          <div
            className={expanded ? 'hidden' : 'mb-1 flex justify-end'}
            hidden={expanded || undefined}
          >
            <button
              type="button"
              onClick={open}
              aria-haspopup="dialog"
              className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[12px] text-stone transition-colors hover:bg-ink/5 hover:text-ink"
            >
              <Maximize2 size={13} strokeWidth={1.75} aria-hidden="true" />
              Perbesar
            </button>
          </div>
        ) : null}
        {/* Same elements inline and expanded, so visual state never remounts. */}
        <div
          ref={viewportRef}
          className={
            expanded
              ? 'flex min-h-0 flex-1 overflow-auto p-3 [scrollbar-gutter:stable_both-edges]'
              : 'min-w-0 max-w-full overflow-x-auto'
          }
        >
          <div
            // Auto margins centre a visual that fits and keep every edge of a
            // larger one reachable by scrolling.
            className={expanded ? 'm-auto shrink-0' : 'min-w-0'}
            style={expanded ? { width: contentWidth, zoom: scale } : undefined}
          >
            <div ref={contentRef} className="min-w-0">
              {children}
            </div>
          </div>
        </div>
      </div>
    </>
  )

  const overlay = (
    <>
      {expanded ? (
        <div
          className="fixed inset-0 z-40 bg-black/40"
          aria-hidden="true"
          onClick={close}
        />
      ) : null}
      {panel}
    </>
  )

  return (
    <PresentationProvider value={{ mode, expanded, viewportOverride }}>
      <div
        ref={wrapperRef}
        className="min-w-0"
        style={
          expanded && inlineHeight ? { minHeight: inlineHeight } : undefined
        }
      >
        {host ? createPortal(overlay, host) : overlay}
      </div>
    </PresentationProvider>
  )
}
