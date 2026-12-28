import { Globe02Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useEffect, useMemo, useState } from 'react'
import { getFaviconCandidates } from '@/lib/search/sources'
import { cn } from '@/lib/utils'

const faviconStatusCache = new Map<string, 'ok' | 'failed'>()

function firstAvailableIndex(candidates: string[]): number {
  for (let i = 0; i < candidates.length; i++) {
    if (faviconStatusCache.get(candidates[i]) !== 'failed') {
      return i
    }
  }
  return candidates.length
}

export type SourceFaviconProps = {
  url: string
  domain?: string | null
  faviconUrl?: string | null
  size?: number
  className?: string
}

export function SourceFavicon({
  url,
  domain,
  faviconUrl,
  size = 14,
  className,
}: SourceFaviconProps) {
  const candidates = useMemo(
    () => getFaviconCandidates({ url, domain, faviconUrl }),
    [url, domain, faviconUrl],
  )
  const candidatesKey = candidates.join('|')
  const [candidateIndex, setCandidateIndex] = useState(() =>
    firstAvailableIndex(candidates),
  )

  useEffect(() => {
    void candidatesKey
    setCandidateIndex(firstAvailableIndex(candidates))
  }, [candidates, candidatesKey])

  const activeSrc = candidates[candidateIndex]

  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size }}
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[3px]',
        className,
      )}
    >
      {activeSrc ? (
        <img
          src={activeSrc}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => {
            faviconStatusCache.set(activeSrc, 'ok')
          }}
          onError={() => {
            faviconStatusCache.set(activeSrc, 'failed')
            setCandidateIndex((current) => {
              const next = current + 1
              for (let i = next; i < candidates.length; i++) {
                if (faviconStatusCache.get(candidates[i]) !== 'failed') {
                  return i
                }
              }
              return candidates.length
            })
          }}
          className="h-full w-full object-contain"
        />
      ) : (
        <HugeiconsIcon
          icon={Globe02Icon}
          size={Math.max(10, size - 2)}
          strokeWidth={1.75}
          className="text-stone"
        />
      )}
    </span>
  )
}
