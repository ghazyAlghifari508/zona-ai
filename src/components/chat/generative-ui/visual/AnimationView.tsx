import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  type AnimationState,
  nextAnimationStep,
  previousAnimationStep,
  resetAnimation,
  resolveAnimationFrame,
} from '@/lib/generative-ui/animation'
import type { AnimationProps } from '@/lib/generative-ui/visual-schema'
import { usePresentation } from '../presentation-context'
import { SvgCanvas } from '../SvgCanvas'

export function AnimationView({
  animation,
  namespace,
  title,
}: {
  animation: AnimationProps
  namespace: string
  title?: string
}) {
  const [state, setState] = useState<AnimationState>({
    index: 0,
    playing: false,
  })
  const [reducedMotion, setReducedMotion] = useState(false)
  const { expanded } = usePresentation()
  const containerRef = useRef<HTMLElement | null>(null)
  const duration = animation.durationMs ?? 1200
  const total = animation.steps.length
  const frame = useMemo(
    () => resolveAnimationFrame(animation, state.index),
    [animation, state.index],
  )

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    setReducedMotion(media.matches)
    if (animation.autoPlay && !media.matches) {
      setState((current) => ({ ...current, playing: true }))
    }
    const listener = (event: MediaQueryListEvent) => {
      setReducedMotion(event.matches)
      if (event.matches) {
        setState((current) => ({ ...current, playing: false }))
      }
    }
    media.addEventListener('change', listener)
    return () => media.removeEventListener('change', listener)
  }, [animation.autoPlay])

  useEffect(() => {
    if (!state.playing || reducedMotion) return
    const timer = window.setInterval(() => {
      setState((current) =>
        nextAnimationStep(current, total, animation.loop === true),
      )
    }, duration)
    return () => window.clearInterval(timer)
  }, [state.playing, reducedMotion, duration, total, animation.loop])

  useEffect(() => {
    const element = containerRef.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry && !entry.isIntersecting) {
          setState((current) =>
            current.playing ? { ...current, playing: false } : current,
          )
        }
      },
      { threshold: 0.05 },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  return (
    <section
      ref={containerRef}
      className="flex min-w-0 flex-col gap-2"
      aria-label={title ?? 'Animasi'}
    >
      {title && !expanded ? (
        <h4 className="text-[13px] font-medium leading-snug text-ink">
          {title}
        </h4>
      ) : null}
      <div className="min-w-0">
        <SvgCanvas
          doc={animation.svg}
          namespace={namespace}
          overrides={frame.overrides}
          animate={!reducedMotion}
        />
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() =>
            setState((current) => previousAnimationStep(current, total))
          }
          disabled={state.index === 0}
        >
          Sebelumnya
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() =>
            setState((current) => ({ ...current, playing: !current.playing }))
          }
        >
          {state.playing ? 'Jeda' : 'Putar'}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() =>
            setState((current) =>
              nextAnimationStep(current, total, animation.loop === true),
            )
          }
          disabled={state.index === total - 1 && animation.loop !== true}
        >
          Berikutnya
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setState((current) => resetAnimation(current))}
        >
          Reset
        </Button>
        <span
          aria-live="polite"
          className="ml-1 text-[12px] tabular-nums text-stone"
        >
          Langkah {state.index + 1}/{total}
          {frame.label ? ` · ${frame.label}` : ''}
        </span>
      </div>
      {animation.caption ? (
        <p className="text-[12px] leading-snug text-stone">
          {animation.caption}
        </p>
      ) : null}
      {reducedMotion ? (
        <p className="text-[12px] leading-snug text-stone">
          Animasi otomatis dimatikan karena preferensi gerak minimal. Gunakan
          tombol langkah.
        </p>
      ) : null}
    </section>
  )
}
