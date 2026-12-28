import {
  Alert02Icon,
  ArrowDown01Icon,
  Cancel01Icon,
  Search01Icon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useId, useState } from 'react'
import {
  formatSearchStatusLabel,
  isSearchActivityPending,
  type WebSearchActivityState,
} from '@/lib/search/lifecycle'
import { cn } from '@/lib/utils'
import { SourceFavicon } from './SourceFavicon'

type Props = {
  state: WebSearchActivityState
  compact?: boolean
  hidePreviewDomains?: boolean
}

export function SearchActivity({
  state,
  compact = false,
  hidePreviewDomains = false,
}: Props) {
  const [open, setOpen] = useState(false)
  const panelId = useId()

  if (state.phase === 'idle') return null

  const label = formatSearchStatusLabel(state)
  const isSearching = state.phase === 'searching'
  const isPending = isSearchActivityPending(state)
  const isFailed = state.phase === 'failed'
  const isCancelled = state.phase === 'cancelled'
  const hasDetails =
    Boolean(state.query) || state.sources.length > 0 || isFailed
  const previewDomains =
    !hidePreviewDomains &&
    (state.phase === 'found' || state.phase === 'generating')
      ? state.sources.slice(0, compact ? 3 : 5)
      : []

  return (
    <div
      data-testid="search-activity"
      data-phase={state.phase}
      data-scope={state.scope}
      className={cn(compact ? 'mb-2.5 min-w-0' : 'mb-1.5 min-w-0')}
    >
      <div className="flex flex-wrap items-center gap-2">
        {hasDetails ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((value) => !value)}
            data-testid="search-activity-toggle"
            className="inline-flex max-w-full items-center gap-1.5 rounded-md px-1.5 py-1 -ml-1.5 text-left text-[12.5px] font-medium text-stone transition-colors duration-150 hover:bg-ink/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/25"
          >
            {isFailed ? (
              <HugeiconsIcon
                icon={Alert02Icon}
                size={13}
                strokeWidth={1.85}
                className="shrink-0 text-graphite"
                aria-hidden="true"
              />
            ) : isCancelled ? (
              <HugeiconsIcon
                icon={Cancel01Icon}
                size={13}
                strokeWidth={1.85}
                className="shrink-0 text-stone"
                aria-hidden="true"
              />
            ) : (
              <span
                className={cn(
                  'inline-flex shrink-0 items-center justify-center',
                  isSearching && 'search-activity-icon',
                )}
              >
                <HugeiconsIcon
                  icon={Search01Icon}
                  size={13}
                  strokeWidth={1.85}
                  className={isPending ? 'text-ink' : 'text-stone'}
                  aria-hidden="true"
                />
              </span>
            )}
            <span
              role={isPending ? 'status' : undefined}
              aria-live={isPending ? 'polite' : undefined}
              data-testid="search-activity-label"
              className={cn(
                'min-w-0 truncate',
                isPending ? 'text-ink/85' : 'text-stone',
              )}
            >
              {label}
            </span>
            <HugeiconsIcon
              icon={ArrowDown01Icon}
              size={12}
              strokeWidth={1.85}
              aria-hidden="true"
              className={cn(
                'shrink-0 text-stone transition-transform duration-150',
                open && 'rotate-180',
              )}
            />
          </button>
        ) : (
          <div className="inline-flex max-w-full items-center gap-1.5 py-1 text-[12.5px] font-medium text-stone">
            <span
              className={cn(
                'inline-flex shrink-0 items-center justify-center',
                isSearching && 'search-activity-icon',
              )}
            >
              <HugeiconsIcon
                icon={Search01Icon}
                size={13}
                strokeWidth={1.85}
                className={isPending ? 'text-ink' : 'text-stone'}
                aria-hidden="true"
              />
            </span>
            <span
              role={isPending ? 'status' : undefined}
              aria-live={isPending ? 'polite' : undefined}
              data-testid="search-activity-label"
              className={isPending ? 'text-ink/85' : 'text-stone'}
            >
              {label}
            </span>
          </div>
        )}
      </div>

      {previewDomains.length > 0 && (
        <div
          data-testid="search-activity-domains"
          className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5"
        >
          {previewDomains.map((source) => (
            <span
              key={source.id}
              className="inline-flex max-w-full items-center gap-1.5 text-[12px] text-graphite"
            >
              <SourceFavicon
                url={source.url}
                domain={source.domain}
                faviconUrl={source.faviconUrl}
                size={13}
              />
              <span className="max-w-[180px] truncate">{source.domain}</span>
            </span>
          ))}
        </div>
      )}

      {open && hasDetails && (
        <div
          id={panelId}
          data-testid="search-activity-details"
          className="mt-1.5 ml-1.5 space-y-2 border-l border-hairline pl-3 text-[12.5px] text-graphite"
        >
          {state.query && (
            <div className="min-w-0">
              <span className="text-[11px] font-medium text-stone">
                Kueri pencarian
              </span>
              <p className="mt-0.5 break-words text-ink/90">{state.query}</p>
            </div>
          )}
          {state.sources.length > 0 && (
            <div className="min-w-0 space-y-1">
              <span className="text-[11px] font-medium text-stone">
                Sumber ditemukan ({state.sources.length})
              </span>
              <ul className="space-y-1">
                {state.sources.map((source) => (
                  <li key={source.id} className="min-w-0">
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-full items-center gap-1.5 rounded-sm text-graphite transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink/25"
                    >
                      <SourceFavicon
                        url={source.url}
                        domain={source.domain}
                        faviconUrl={source.faviconUrl}
                        size={13}
                      />
                      <span className="truncate font-medium text-ink/85">
                        {source.title ?? source.domain}
                      </span>
                      <span className="shrink-0 text-[11px] text-stone">
                        {source.domain}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {isFailed && state.errorMessage && (
            <p className="text-[12px] text-stone">{state.errorMessage}</p>
          )}
        </div>
      )}
    </div>
  )
}
