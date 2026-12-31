import { ReloadIcon, StopIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { memo, useEffect, useMemo, useRef } from 'react'
import { ProviderIcon } from '@/components/ui/ProviderIcons'
import type { ArtifactPhase } from '@/lib/ai/artifact-stream'
import type { ArtifactDescriptor } from '@/lib/artifacts/contracts'
import {
  getChecklistCopyText,
  resolveChecklistDisplay,
} from '@/lib/chat/checklist'
import type { ResponseActivityState } from '@/lib/chat/response-activity'
import {
  NEUTRAL_RESPONSE_RATING,
  type ResponseRatingState,
} from '@/lib/chat/response-rating'
import type { ArtifactKind } from '@/lib/chat/skills'
import {
  getResponseCopyText,
  hasRenderableResponseContent,
  type ResponsePart,
} from '@/lib/generative-ui/parts'
import { getModelProviderName } from '@/lib/models/filter'
import {
  createCompletedSearchStateFromSources,
  type WebSearchPhase,
} from '@/lib/search/lifecycle'
import {
  buildSourceCitationMap,
  normalizeWebSources,
} from '@/lib/search/sources'
import { cn } from '@/lib/utils'
import { humanizeGenerationError } from '@/lib/utils/error-display'
import { ArtifactProgress } from './ArtifactProgress'
import { AssistantContent } from './AssistantContent'
import { useCompareReadingMode } from './CompareReadingMode'
import { CompareReadingToggle } from './CompareReadingToggle'
import { CopyButton } from './CopyButton'
import { FileCard } from './FileCard'
import { InlineCitationSourcesProvider } from './InlineCitation'
import { InlineError } from './InlineError'
import { InterruptedResponseNotice } from './InterruptedResponseNotice'
import { MarkdownContent } from './MarkdownContent'
import { ReasoningSection } from './ReasoningSection'
import { ResponseActivityIndicator } from './ResponseActivityIndicator'
import { ResponseRatingControls } from './ResponseRatingControls'
import { SearchActivity } from './SearchActivity'
import { type CitationSource, SourcePreviews } from './SourcePreviews'
import { useCompareCardOverflow } from './useCompareCardOverflow'
import { findCatalogEntry, useModelCatalog } from './useModelCatalog'

type Generation = {
  id: string
  clientKey?: string
  serverGenerationId?: string | null
  responseRating?: ResponseRatingState
  modelId: string
  status: string
  content?: string | null
  contentParts?: ResponsePart[]
  reasoningContent?: string | null
  promptTokens?: number | null
  completionTokens?: number | null
  totalTokens?: number | null
  latencyMs?: number | null
  timeToFirstTokenMs?: number | null
  error?: unknown
  artifact?: ArtifactDescriptor
  artifactPhase?: ArtifactPhase
  artifactSection?: string
  artifactKind?: ArtifactKind
  artifactErrorMessage?: string
  activity?: ResponseActivityState
  webSources?: CitationSource[]
  unsaved?: boolean
}

type Props = {
  generation: Generation
  suppressWaitingDots?: boolean
  sharedSearchPhase?: WebSearchPhase
  hasSharedSearch?: boolean
  onRetry?: (generationId: string) => void
  onStop?: (generationId: string) => void
  onCopy?: (content: string) => void
  onOpenArtifact?: (artifact: ArtifactDescriptor) => void
  onRateResponse?: (generationRunId: string, next: ResponseRatingState) => void
}

export const ModelColumn = memo(function ModelColumn({
  generation,
  suppressWaitingDots = false,
  sharedSearchPhase,
  hasSharedSearch = false,
  onRetry,
  onStop,
  onCopy,
  onOpenArtifact,
  onRateResponse,
}: Props) {
  const catalog = useModelCatalog()
  const entry = findCatalogEntry(catalog, generation.modelId)
  const providerName = getModelProviderName(entry, generation.modelId)
  const cardRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const hasHiddenContent = useCompareCardOverflow(scrollRef, contentRef)
  const { isReading, startReading, stopReading } = useCompareReadingMode(
    generation.clientKey ?? generation.id,
  )

  useEffect(() => {
    if (isReading && hasHiddenContent === false) stopReading()
  }, [isReading, hasHiddenContent, stopReading])

  useEffect(() => {
    if (!isReading) return

    const handleEscape = (event: KeyboardEvent) => {
      const isInsideCard =
        event.target instanceof Node && cardRef.current?.contains(event.target)
      if (event.key === 'Escape' && isInsideCard) stopReading()
    }
    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [isReading, stopReading])

  const getCopyText = () => {
    if (!generation.content) return ''
    const display = resolveChecklistDisplay(generation.content, false)
    return display?.status === 'ready'
      ? getChecklistCopyText(display.checklist)
      : getResponseCopyText(generation.content)
  }

  const normalizedSources = useMemo(
    () =>
      generation.webSources && generation.webSources.length > 0
        ? normalizeWebSources(generation.webSources, {
            preservePositions: true,
          })
        : [],
    [generation.webSources],
  )
  const citationMap = useMemo(
    () => buildSourceCitationMap(normalizedSources),
    [normalizedSources],
  )
  const columnSearchState = useMemo(() => {
    if (hasSharedSearch || normalizedSources.length === 0) return undefined
    if (generation.status === 'streaming' || generation.status === 'queued') {
      return undefined
    }
    return createCompletedSearchStateFromSources(normalizedSources, 'single')
  }, [hasSharedSearch, generation.status, normalizedSources])

  const hasVisibleContent =
    (generation.contentParts?.length ?? 0) > 0 ||
    hasRenderableResponseContent(
      generation.content ?? '',
      generation.status === 'streaming',
    )
  const isStreamingOrQueued =
    generation.status === 'streaming' || generation.status === 'queued'
  const isWaiting = !suppressWaitingDots && isStreamingOrQueued
  const effectiveSearchPhase = sharedSearchPhase ?? columnSearchState?.phase

  // A failed column with an answer keeps it; the error sits underneath.
  const isInterrupted = generation.status === 'failed' && hasVisibleContent
  const isErrorOnly =
    !isInterrupted &&
    (generation.status === 'failed' ||
      (generation.status === 'completed' &&
        !hasVisibleContent &&
        !generation.artifact))

  const ratableGenerationId = generation.serverGenerationId
  const displayError = humanizeGenerationError(
    generation.error ??
      (isErrorOnly
        ? 'Model tidak menghasilkan jawaban akhir. Coba lagi.'
        : null),
  )
  const errorCode =
    typeof generation.error === 'object' &&
    generation.error !== null &&
    'code' in generation.error &&
    typeof generation.error.code === 'string'
      ? generation.error.code
      : 'ERR-001'

  return (
    <div
      ref={cardRef}
      data-testid="model-column"
      className="flex min-h-[140px] max-h-[640px] max-sm:max-h-[min(640px,85dvh)] sm:max-h-[680px] min-w-0 max-w-full w-full flex-col overflow-hidden rounded-lg border border-hairline bg-pure-white"
    >
      <div
        data-testid="model-column-header"
        className="flex shrink-0 items-center justify-between rounded-t-lg border-b border-hairline bg-pure-white p-3"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-hairline bg-pure-white text-ink">
            <ProviderIcon
              provider={entry?.provider ?? 'zona-router'}
              vendor={entry?.vendor}
              iconKey={entry?.iconKey}
              size={14}
            />
          </span>
          <div className="flex flex-col min-w-0">
            <span className="truncate text-[13.5px] font-semibold leading-tight text-ink">
              {entry?.displayName ?? 'Model AI'}
            </span>
            <span className="truncate text-[11px] font-medium leading-tight text-stone">
              {providerName}
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {generation.status === 'streaming' && onStop && (
            <button
              type="button"
              data-testid={`stop-${generation.id}`}
              onClick={() => onStop(generation.id)}
              className="inline-flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-md text-stone hover:bg-ink/5 hover:text-ink"
              aria-label="Stop"
            >
              <HugeiconsIcon
                icon={StopIcon}
                size={14}
                strokeWidth={1.75}
                fill="currentColor"
              />
            </button>
          )}
          <div className="flex h-7 w-7 shrink-0 items-center justify-center">
            {hasHiddenContent === true && (
              <CompareReadingToggle
                pressed={isReading}
                onPressedChange={(pressed) => {
                  if (pressed) startReading()
                  else stopReading()
                }}
                testId={`reading-toggle-${generation.id}`}
              />
            )}
          </div>
          {!isStreamingOrQueued && generation.content && (
            <CopyButton
              content={getCopyText()}
              onCopied={onCopy}
              testId={`copy-${generation.id}`}
              className="h-7 w-7 min-h-0 justify-center rounded-md p-0 text-stone"
            />
          )}
          {onRateResponse &&
            ratableGenerationId &&
            generation.status === 'completed' &&
            generation.content &&
            !generation.artifact && (
              <ResponseRatingControls
                testId={`response-rating-${ratableGenerationId}`}
                generationRunId={ratableGenerationId}
                state={generation.responseRating ?? NEUTRAL_RESPONSE_RATING}
                onChange={(next) => onRateResponse(ratableGenerationId, next)}
              />
            )}
        </div>
      </div>

      <div
        ref={scrollRef}
        data-testid="model-column-content"
        tabIndex={isReading ? 0 : undefined}
        className={cn(
          'min-h-0 min-w-0 flex-1 p-4',
          isReading
            ? 'zona-scroll compare-card-reading overflow-x-hidden overflow-y-auto'
            : 'overflow-hidden',
        )}
      >
        <div ref={contentRef} className="min-w-0">
          {generation.reasoningContent && (
            <ReasoningSection
              content={generation.reasoningContent}
              scrollable={isReading}
            />
          )}
          {isErrorOnly ? (
            <div className="flex min-w-0 flex-col items-center justify-center gap-3 py-8 text-center">
              <InlineError
                code={errorCode}
                message={displayError.userMessage}
                technicalDetail={displayError.technicalDetail}
                scrollable={isReading}
              />
              {onRetry && (
                <button
                  type="button"
                  data-testid={`retry-${generation.id}`}
                  onClick={() => onRetry(generation.id)}
                  className="inline-flex items-center gap-1 rounded-md border border-hairline bg-pure-white px-3 py-1.5 text-sm text-ink hover:bg-ink/5"
                >
                  <HugeiconsIcon
                    icon={ReloadIcon}
                    size={14}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />{' '}
                  Coba lagi
                </button>
              )}
            </div>
          ) : (
            <>
              {columnSearchState && (
                <SearchActivity state={columnSearchState} compact={true} />
              )}
              {generation.artifactPhase && (
                <ArtifactProgress
                  kind={
                    generation.artifactKind ??
                    generation.artifact?.kind ??
                    'prd'
                  }
                  phase={generation.artifactPhase}
                  section={generation.artifactSection}
                  errorMessage={generation.artifactErrorMessage}
                />
              )}
              <ResponseActivityIndicator
                activity={generation.activity}
                isActive={isWaiting}
                hasVisibleContent={hasVisibleContent}
                searchPhase={effectiveSearchPhase}
                compact={true}
                model={entry}
              />
              <InlineCitationSourcesProvider value={citationMap}>
                <AssistantContent
                  content={generation.content ?? ''}
                  contentParts={generation.contentParts}
                  isStreaming={generation.status === 'streaming'}
                  storageKey={`gen:${generation.serverGenerationId ?? generation.id}`}
                  modelLabel={entry?.displayName ?? 'Model AI'}
                  renderMarkdown={(text) => (
                    <div className="min-w-0">
                      {text ? (
                        <MarkdownContent
                          text={text}
                          trimPartialCitations={
                            generation.status === 'streaming' &&
                            (hasSharedSearch || normalizedSources.length > 0)
                          }
                          className="chat-prose max-w-none min-w-0 text-[15px] leading-relaxed [overflow-wrap:anywhere] text-ink"
                        />
                      ) : null}
                    </div>
                  )}
                />
              </InlineCitationSourcesProvider>
              {normalizedSources.length > 0 && (
                <SourcePreviews sources={normalizedSources} compact={true} />
              )}
              {generation.artifact ? (
                <FileCard
                  artifact={generation.artifact}
                  onOpen={onOpenArtifact}
                />
              ) : null}
              {isInterrupted && (
                <InterruptedResponseNotice
                  code={errorCode}
                  unsaved={generation.unsaved}
                  onRetry={onRetry ? () => onRetry(generation.id) : undefined}
                  retryTestId={`retry-${generation.id}`}
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
})
