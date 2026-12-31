import { type CSSProperties, useEffect, useLayoutEffect, useState } from 'react'

const ANCHOR_SELECTOR = '[data-analytics-consent-anchor]'
const GAP = 8
const MIN_INSET = 12
const MAX_WIDTH = 360

export type ConsentPlacementMode = 'viewport' | 'composer' | 'suppressed'

export type ConsentPlacement = {
  mode: ConsentPlacementMode
  style: CSSProperties
}

export const VIEWPORT_PLACEMENT: ConsentPlacement = {
  mode: 'viewport',
  style: {},
}

const SUPPRESSED_PLACEMENT: ConsentPlacement = {
  mode: 'suppressed',
  style: {},
}

function samePlacement(a: ConsentPlacement, b: ConsentPlacement): boolean {
  return (
    a.mode === b.mode &&
    a.style.bottom === b.style.bottom &&
    a.style.right === b.style.right &&
    a.style.maxWidth === b.style.maxWidth
  )
}

export function measureConsentPlacement(): ConsentPlacement {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return VIEWPORT_PLACEMENT
  }
  const anchor = document.querySelector(ANCHOR_SELECTOR)
  if (!(anchor instanceof HTMLElement)) return VIEWPORT_PLACEMENT

  const viewportWidth =
    document.documentElement.clientWidth || window.innerWidth
  const viewportHeight = window.innerHeight
  if (!viewportWidth || !viewportHeight) return VIEWPORT_PLACEMENT

  const rect = anchor.getBoundingClientRect()
  if (rect.width < 1 || rect.height < 1) return SUPPRESSED_PLACEMENT

  return {
    mode: 'composer',
    style: {
      bottom: `${Math.max(MIN_INSET, Math.round(viewportHeight - rect.top + GAP))}px`,
      right: `${Math.max(MIN_INSET, Math.round(viewportWidth - rect.right))}px`,
      maxWidth: `${Math.max(MIN_INSET, Math.min(MAX_WIDTH, Math.round(rect.width)))}px`,
    },
  }
}

const useIsomorphicLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect

export function useConsentPlacement(): ConsentPlacement {
  const [placement, setPlacement] =
    useState<ConsentPlacement>(VIEWPORT_PLACEMENT)

  useIsomorphicLayoutEffect(() => {
    const next = measureConsentPlacement()
    setPlacement((current) => (samePlacement(current, next) ? current : next))
  }, [])

  useEffect(() => {
    let frame: number | null = null
    const update = () => {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        frame = null
        const next = measureConsentPlacement()
        setPlacement((current) =>
          samePlacement(current, next) ? current : next,
        )
      })
    }

    const anchor = document.querySelector(ANCHOR_SELECTOR)
    const observer =
      typeof ResizeObserver === 'undefined' || !(anchor instanceof HTMLElement)
        ? null
        : new ResizeObserver(update)
    if (observer && anchor instanceof HTMLElement) observer.observe(anchor)

    const viewport = window.visualViewport
    window.addEventListener('resize', update)
    viewport?.addEventListener('resize', update)
    viewport?.addEventListener('scroll', update)
    update()

    return () => {
      if (frame !== null) cancelAnimationFrame(frame)
      observer?.disconnect()
      window.removeEventListener('resize', update)
      viewport?.removeEventListener('resize', update)
      viewport?.removeEventListener('scroll', update)
    }
  }, [])

  return placement
}
