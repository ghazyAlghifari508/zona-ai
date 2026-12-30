import { LinkSquare02Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useMemo, useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  type NormalizedWebSource,
  normalizeWebSources,
  type RawWebSourceInput,
} from '@/lib/search/sources'
import { cn } from '@/lib/utils'
import { SourceFavicon } from './SourceFavicon'

export type CitationSource = RawWebSourceInput & {
  url: string
  title: string | null
  snippet: string | null
  position: number
  score?: number | null
}

type Props = {
  sources: ReadonlyArray<CitationSource | NormalizedWebSource>
  compact?: boolean
}

export function SourcePreviews({ sources, compact = false }: Props) {
  const [open, setOpen] = useState(false)
  const normalized = useMemo(
    () => normalizeWebSources(sources, { preservePositions: true }),
    [sources],
  )

  if (normalized.length === 0) return null

  const maxVisible = compact ? 2 : 3
  const visible = normalized.slice(0, maxVisible)
  const extraCount = Math.max(0, normalized.length - visible.length)

  return (
    <section
      aria-label="Sumber web"
      data-testid="source-previews"
      className="mt-2.5 min-w-0"
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-stone">Sumber</span>
      </div>
      <div
        className={cn(
          'grid gap-2',
          compact
            ? visible.length === 1
              ? 'grid-cols-1'
              : 'grid-cols-1 min-[420px]:grid-cols-2'
            : visible.length === 1
              ? 'grid-cols-1 sm:max-w-[260px]'
              : visible.length === 2
                ? 'grid-cols-1 sm:grid-cols-2'
                : 'grid-cols-1 sm:grid-cols-3',
        )}
      >
        {visible.map((source) => (
          <a
            key={source.id}
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
            data-testid={`source-preview-${source.position}`}
            className="flex min-w-0 flex-col gap-1 rounded-lg border border-hairline bg-pure-white px-2.5 py-2 transition-colors duration-150 hover:bg-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/25"
          >
            <div className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-stone">
              <SourceFavicon
                url={source.url}
                domain={source.domain}
                faviconUrl={source.faviconUrl}
                size={14}
              />
              <span className="min-w-0 flex-1 truncate">{source.domain}</span>
              <span className="shrink-0 tabular-nums text-[11px] text-stone">
                {source.position + 1}
              </span>
            </div>
            <div className="line-clamp-1 text-[12.5px] font-medium leading-snug text-ink">
              {source.title ?? source.domain}
            </div>
          </a>
        ))}
      </div>
      {extraCount > 0 && (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <button
              type="button"
              data-testid="sources-more-trigger"
              className="mt-2 inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 -ml-1.5 text-[12px] font-medium text-stone transition-colors duration-150 hover:bg-ink/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/25"
            >
              <span className="flex -space-x-1" aria-hidden="true">
                {normalized.slice(maxVisible, maxVisible + 3).map((item) => (
                  <SourceFavicon
                    key={item.id}
                    url={item.url}
                    domain={item.domain}
                    faviconUrl={item.faviconUrl}
                    size={13}
                    className="rounded-full bg-pure-white ring-1 ring-pure-white"
                  />
                ))}
              </span>
              <span>+{extraCount} sumber lainnya</span>
            </button>
          </DialogTrigger>
          <DialogContent
            data-testid="sources-dialog"
            className="w-[calc(100vw-2rem)] max-w-lg max-h-[min(80dvh,calc(var(--visual-viewport-height,100dvh)-1rem))] gap-3 overflow-y-auto p-5"
          >
            <DialogHeader className="text-left">
              <DialogTitle className="text-[16px]">
                Semua sumber ({normalized.length})
              </DialogTitle>
              <DialogDescription className="text-[12.5px]">
                Daftar lengkap sumber web yang digunakan untuk jawaban ini.
              </DialogDescription>
            </DialogHeader>
            <ul className="divide-y divide-hairline">
              {normalized.map((source) => (
                <li key={source.id} className="py-3 first:pt-1 last:pb-1">
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid={`source-list-item-${source.position}`}
                    className="group flex items-start gap-2.5 rounded-md p-1 -m-1 transition-colors hover:bg-paper focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/25"
                  >
                    <SourceFavicon
                      url={source.url}
                      domain={source.domain}
                      faviconUrl={source.faviconUrl}
                      size={16}
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-[11.5px] text-stone">
                        <span className="min-w-0 truncate">
                          {source.domain}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          [{source.position + 1}]
                        </span>
                        {source.publishedDate && (
                          <span className="shrink-0 text-stone">
                            · {source.publishedDate}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-[13.5px] font-medium leading-snug text-ink group-hover:text-notion-blue">
                        {source.title ?? source.domain}
                      </div>
                      {source.snippet && (
                        <p className="mt-1 line-clamp-2 text-[12.5px] leading-relaxed text-graphite">
                          {source.snippet}
                        </p>
                      )}
                    </div>
                    <HugeiconsIcon
                      icon={LinkSquare02Icon}
                      size={14}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="mt-1 shrink-0 text-stone group-hover:text-ink"
                    />
                  </a>
                </li>
              ))}
            </ul>
          </DialogContent>
        </Dialog>
      )}
    </section>
  )
}
