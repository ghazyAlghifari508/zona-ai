import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import {
  getPresentationPolicy,
  type PresentationPolicy,
} from '@/lib/generative-ui/presentation'
import type {
  GenerativeUiPreviewViewport,
  GenerativeUiSpec,
} from '@/lib/generative-ui/schema'
import type { VisualizationSpec } from '@/lib/generative-ui/visual-schema'
import { cn } from '@/lib/utils'
import { PresentationProvider } from './presentation-context'

const ZOOM_MIN = 0.5
const ZOOM_MAX = 3
const ZOOM_STEP = 0.25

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
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const [width, setWidth] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const [zoom, setZoom] = useState(1)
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
    setZoom(1)
    setViewportOverride(undefined)
  }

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
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const zoomBy = (delta: number) => {
    setZoom((current) =>
      Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, current + delta)),
    )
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
          expanded
            ? 'fixed inset-2 z-50 flex min-h-0 flex-col overflow-hidden rounded-xl border border-hairline-strong bg-pure-white sm:inset-6'
            : undefined,
        )}
      >
        {expanded ? (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-hairline px-3 py-2">
            <div className="flex min-w-0 flex-col">
              <span className="min-w-0 truncate text-[13px] font-medium text-ink">
                {policy.title}
              </span>
              {modelLabel ? (
                <span className="min-w-0 truncate text-[11px] text-stone">
                  Dari {modelLabel}
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {policy.viewportSelectable
                ? VIEWPORT_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={viewportOverride === option.value}
                      onClick={() => setViewportOverride(option.value)}
                      className={cn(
                        'h-7 rounded px-2 text-[12px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-notion-blue',
                        viewportOverride === option.value
                          ? 'bg-ink/10 font-medium text-ink'
                          : 'text-stone hover:text-ink',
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
                    onClick={() => zoomBy(-ZOOM_STEP)}
                    disabled={zoom <= ZOOM_MIN}
                    className="h-7 rounded px-2 text-[12px] text-stone hover:text-ink disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-notion-blue"
                  >
                    Perkecil
                  </button>
                  <span className="min-w-10 text-center text-[12px] tabular-nums text-stone">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => zoomBy(ZOOM_STEP)}
                    disabled={zoom >= ZOOM_MAX}
                    className="h-7 rounded px-2 text-[12px] text-stone hover:text-ink disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-notion-blue"
                  >
                    Perbesar
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(1)}
                    className="h-7 rounded px-2 text-[12px] text-stone hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-notion-blue"
                  >
                    Reset zoom
                  </button>
                </>
              ) : null}
              <button
                type="button"
                onClick={close}
                className="h-7 rounded border border-hairline px-2.5 text-[12px] font-medium text-ink hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-notion-blue"
              >
                Tutup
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
              className="rounded px-1.5 py-0.5 text-[12px] text-stone transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-notion-blue"
            >
              Perbesar
            </button>
          </div>
        ) : null}
        <div
          className={expanded ? 'min-h-0 flex-1 overflow-auto p-3' : 'min-w-0'}
        >
          <div
            className="min-w-0"
            style={
              expanded && zoom !== 1
                ? {
                    transform: `scale(${zoom})`,
                    transformOrigin: 'top left',
                    width: `${100 / zoom}%`,
                  }
                : undefined
            }
          >
            {children}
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
