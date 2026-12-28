import { LinkSquare02Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import type { NormalizedWebSource } from '@/lib/search/sources'
import { SourceFavicon } from './SourceFavicon'

const EMPTY_CITATION_MAP = new Map<number, NormalizedWebSource>()

export const CitationSourcesContext =
  createContext<ReadonlyMap<number, NormalizedWebSource>>(EMPTY_CITATION_MAP)

export const InlineCitationSourcesProvider = CitationSourcesContext.Provider

export function useCitationSources() {
  return useContext(CitationSourcesContext)
}

export function InlineCitationChip({ index }: { index: number }) {
  const sourceMap = useCitationSources()
  const source = sourceMap.get(index)
  const [open, setOpen] = useState(false)
  const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (openTimerRef.current) clearTimeout(openTimerRef.current)
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
    }
  }, [])

  if (!source) {
    return <span className="text-stone">[{index}]</span>
  }

  const clearTimers = () => {
    if (openTimerRef.current) {
      clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }

  const scheduleOpen = () => {
    clearTimers()
    openTimerRef.current = setTimeout(() => {
      setOpen(true)
    }, 140)
  }

  const scheduleClose = () => {
    clearTimers()
    closeTimerRef.current = setTimeout(() => {
      setOpen(false)
    }, 120)
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-testid={`inline-citation-${index}`}
          aria-label={`Sumber ${index}: ${source.title ?? source.domain}, ${source.domain}`}
          onPointerEnter={(event) => {
            if (event.pointerType === 'mouse') scheduleOpen()
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse') scheduleClose()
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && open) {
              event.stopPropagation()
              setOpen(false)
            }
          }}
          className="mx-0.5 inline-flex h-[18px] items-center gap-1 rounded-[5px] border border-hairline bg-paper px-1 align-middle text-[11px] font-medium leading-none tabular-nums text-stone transition-colors duration-150 hover:border-hairline-strong hover:bg-ink/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/25"
        >
          <SourceFavicon
            url={source.url}
            domain={source.domain}
            faviconUrl={source.faviconUrl}
            size={11}
          />
          <span>{index}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="center"
        sideOffset={6}
        data-testid={`inline-citation-preview-${index}`}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') clearTimers()
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === 'mouse') scheduleClose()
        }}
        onOpenAutoFocus={(event) => event.preventDefault()}
        className="w-[min(18rem,calc(100vw-2rem))] p-3 text-[12.5px] leading-snug"
      >
        <div className="flex items-center gap-1.5 text-[11.5px] text-stone">
          <SourceFavicon
            url={source.url}
            domain={source.domain}
            faviconUrl={source.faviconUrl}
            size={14}
          />
          <span className="min-w-0 truncate">{source.domain}</span>
          <span className="ml-auto shrink-0 tabular-nums text-stone">
            [{index}]
          </span>
        </div>
        {source.title && (
          <p className="mt-1.5 line-clamp-2 font-semibold text-ink">
            {source.title}
          </p>
        )}
        {source.snippet && (
          <p className="mt-1 line-clamp-3 text-graphite">{source.snippet}</p>
        )}
        {source.publishedDate && (
          <p className="mt-1 text-[11px] text-stone">{source.publishedDate}</p>
        )}
        <a
          href={source.url}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-flex items-center gap-1 rounded-sm text-[12px] font-medium text-notion-blue hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/25"
        >
          Buka sumber
          <HugeiconsIcon
            icon={LinkSquare02Icon}
            size={12}
            strokeWidth={1.85}
            aria-hidden="true"
          />
        </a>
      </PopoverContent>
    </Popover>
  )
}
