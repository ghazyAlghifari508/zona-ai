import { type ReactNode, useEffect, useRef, useState } from 'react'
import {
  PREVIEW_VIEWPORT_LIMITS,
  resolvePreviewViewport,
} from '@/lib/generative-ui/presentation'
import type { GenerativeUiPreviewViewport } from '@/lib/generative-ui/schema'
import { usePresentation } from './presentation-context'

export function VirtualViewport({
  viewport,
  children,
}: {
  viewport: GenerativeUiPreviewViewport
  children: ReactNode
}) {
  const resolved = resolvePreviewViewport(viewport)
  const { expanded } = usePresentation()
  const outerRef = useRef<HTMLDivElement | null>(null)
  const innerRef = useRef<HTMLDivElement | null>(null)
  const [metrics, setMetrics] = useState({ outerWidth: 0, innerHeight: 0 })

  useEffect(() => {
    const outer = outerRef.current
    const inner = innerRef.current
    if (!outer || !inner) return
    const measure = () => {
      // Local width: the viewer's CSS zoom would otherwise scale it twice.
      const outerWidth = outer.clientWidth
      const innerHeight = Math.round(inner.scrollHeight)
      setMetrics((current) =>
        Math.abs(current.outerWidth - outerWidth) < 1 &&
        Math.abs(current.innerHeight - innerHeight) < 1
          ? current
          : { outerWidth, innerHeight },
      )
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(outer)
    observer.observe(inner)
    return () => observer.disconnect()
  }, [])

  const scale =
    metrics.outerWidth > 0
      ? Math.min(1, metrics.outerWidth / resolved.width)
      : 1
  const interactive = scale >= PREVIEW_VIEWPORT_LIMITS.interactiveScale
  const outerHeight =
    metrics.innerHeight > 0 ? Math.ceil(metrics.innerHeight * scale) : undefined

  return (
    <div className="min-w-0 w-full">
      <div
        ref={outerRef}
        data-preview-viewport={resolved.kind}
        className="relative min-w-0 w-full overflow-hidden"
        style={{ height: outerHeight }}
      >
        <div
          ref={innerRef}
          className="@container min-w-0"
          style={{
            width: resolved.width,
            minHeight: resolved.height,
            transform: scale !== 1 ? `scale(${scale})` : undefined,
            transformOrigin: 'top left',
          }}
          inert={interactive ? undefined : true}
        >
          {children}
        </div>
      </div>
      {!interactive && !expanded ? (
        <p className="mt-1 text-[12px] leading-snug text-stone">
          Pratinjau diperkecil agar sesuai kolom. Gunakan Perbesar untuk
          berinteraksi.
        </p>
      ) : null}
    </div>
  )
}
