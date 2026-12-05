import { type RefObject, useEffect, useState } from 'react'
import { hasHiddenVerticalContent } from '@/lib/chat/compare-card-overflow'

export function useCompareCardOverflow(
  scrollRef: RefObject<HTMLElement | null>,
  contentRef: RefObject<HTMLElement | null>,
): boolean | null {
  const [hasHiddenContent, setHasHiddenContent] = useState<boolean | null>(null)

  useEffect(() => {
    const scrollElement = scrollRef.current
    const contentElement = contentRef.current
    if (!scrollElement || !contentElement) return

    const measure = () => {
      // Zero height means layout was skipped (content-visibility), so keep the last reading.
      if (scrollElement.clientHeight === 0) return
      setHasHiddenContent(hasHiddenVerticalContent(scrollElement))
    }
    measure()

    if (typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver(measure)
    observer.observe(scrollElement)
    observer.observe(contentElement)
    return () => observer.disconnect()
  }, [scrollRef, contentRef])

  return hasHiddenContent
}
