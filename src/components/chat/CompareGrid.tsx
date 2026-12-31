import { Alert02Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useMemo } from 'react'
import type { ArtifactDescriptor } from '@/lib/artifacts/contracts'
import {
  COMPARE_SCROLL_CLASS,
  getCompareGridClasses,
} from '@/lib/chat/compare-card-width'
import type { ResponseActivityState } from '@/lib/chat/response-activity'
import type { ResponseRatingState } from '@/lib/chat/response-rating'
import {
  createCompletedSearchStateFromSources,
  type WebSearchActivityState,
} from '@/lib/search/lifecycle'
import { normalizeWebSources } from '@/lib/search/sources'
import { ModelColumn } from './ModelColumn'
import { SearchActivity } from './SearchActivity'
import type { CitationSource } from './SourcePreviews'
import { findCatalogEntry, useModelCatalog } from './useModelCatalog'

type Generation = {
  id: string
  clientKey?: string
  serverGenerationId?: string | null
  responseRating?: ResponseRatingState
  modelId: string
  status: string
  content?: string | null
  reasoningContent?: string | null
  promptTokens?: number | null
  completionTokens?: number | null
  totalTokens?: number | null
  latencyMs?: number | null
  timeToFirstTokenMs?: number | null
  error?: unknown
  artifact?: ArtifactDescriptor
  artifactPhase?: import('@/lib/ai/artifact-stream').ArtifactPhase
  artifactSection?: string
  artifactKind?: import('@/lib/chat/skills').ArtifactKind
  artifactErrorMessage?: string
  activity?: ResponseActivityState
  webSources?: CitationSource[]
}

type ComparisonRun = {
  id: string
  userMessage?: { content: string } | null
  userMessageContent?: string
  content?: string
}

type Props = {
  comparisonRun?: ComparisonRun | null
  generations: Generation[]
  sharedSearchState?: WebSearchActivityState
  onRetry?: (generationId: string) => void
  onRateResponse?: (generationRunId: string, next: ResponseRatingState) => void
  onStop?: (generationId: string) => void
  onOpenArtifact?: (artifact: ArtifactDescriptor) => void
  onOpenArtifacts?: (artifacts: ArtifactDescriptor[]) => void
  userPrompt?: string
}

export function CompareGrid({
  comparisonRun,
  generations,
  sharedSearchState,
  onRetry,
  onRateResponse,
  onStop,
  onOpenArtifact,
  onOpenArtifacts,
  userPrompt,
}: Props) {
  const catalog = useModelCatalog()
  const prompt =
    userPrompt ??
    comparisonRun?.userMessage?.content ??
    comparisonRun?.userMessageContent ??
    comparisonRun?.content ??
    ''

  const modelSlots = new Map<string, Generation[]>()
  for (const generation of generations) {
    const responses = modelSlots.get(generation.modelId) ?? []
    responses.push(generation)
    modelSlots.set(generation.modelId, responses)
  }
  const { containerClass, gridClass } = getCompareGridClasses(generations)
  const successfulArtifacts = generations.flatMap((generation) =>
    generation.status === 'completed' && generation.artifact
      ? [generation.artifact]
      : [],
  )
  const persistedSharedSearch = useMemo(() => {
    if (sharedSearchState && sharedSearchState.phase !== 'idle') {
      return { state: sharedSearchState, isShared: true }
    }
    const sourceSets = generations.map((gen) =>
      gen.webSources && gen.webSources.length > 0
        ? normalizeWebSources(gen.webSources, { preservePositions: true })
        : [],
    )
    const nonEmpty = sourceSets.filter((set) => set.length > 0)
    if (nonEmpty.length === 0) return null
    const signature = (set: (typeof nonEmpty)[number]) =>
      set.map((item) => `${item.position}:${item.url}`).join('|')
    const firstSig = signature(nonEmpty[0])
    const allMatch = nonEmpty.every((set) => signature(set) === firstSig)
    if (!allMatch) return null
    const state = createCompletedSearchStateFromSources(nonEmpty[0], 'shared')
    return state ? { state, isShared: true } : null
  }, [generations, sharedSearchState])
  const anyColumnHasContent = generations.some((gen) =>
    Boolean(gen.content && gen.content.trim().length > 0),
  )
  const suppressWaitingDots = Boolean(
    sharedSearchState &&
      (sharedSearchState.phase === 'searching' ||
        sharedSearchState.phase === 'found'),
  )

  return (
    <div className={`space-y-4 ${containerClass}`}>
      {prompt && (
        <div className="flex w-full justify-end py-3">
          <div className="max-w-[min(78%,680px)] rounded-[20px] rounded-br-[4px] bg-accent px-4 py-2.5 text-[15px] font-normal leading-[1.5] text-white shadow-sm shadow-black/10 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {prompt}
          </div>
        </div>
      )}
      {onOpenArtifacts && successfulArtifacts.length > 0 ? (
        <div className="flex justify-end">
          <button
            type="button"
            data-testid="compare-open-all"
            onClick={() => onOpenArtifacts(successfulArtifacts)}
            className="inline-flex min-h-10 cursor-pointer items-center rounded-md border border-hairline bg-pure-white px-3 text-[13px] font-medium text-ink transition-colors hover:bg-paper"
          >
            Open all files
          </button>
        </div>
      ) : null}
      {persistedSharedSearch && (
        <SearchActivity
          state={persistedSharedSearch.state}
          compact={true}
          hidePreviewDomains={anyColumnHasContent}
        />
      )}
      <div className={`@container/compare ${COMPARE_SCROLL_CLASS}`}>
        <div
          data-testid="compare-grid"
          className={`${gridClass} @max-[1080px]/compare:grid-cols-1`}
        >
          {Array.from(modelSlots, ([modelId, responses]) => {
            const entry = findCatalogEntry(catalog, modelId)
            const isDisabled = entry?.isActive === false
            return (
              <div
                key={modelId}
                data-testid={`compare-column-${modelId}`}
                className="flex flex-col min-w-0"
              >
                {isDisabled && (
                  <div
                    data-testid={`column-disabled-indicator-${modelId}`}
                    className="mb-2.5 flex items-start gap-1.5 text-[11.5px] leading-snug text-coral"
                  >
                    <HugeiconsIcon
                      icon={Alert02Icon}
                      size={13}
                      strokeWidth={2}
                      className="mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 break-words">
                      <span className="font-medium">Tidak tersedia</span>
                      {entry.disabledReason ? ` — ${entry.disabledReason}` : ''}
                    </span>
                  </div>
                )}
                <div className="flex min-w-0 flex-col gap-4 md:gap-5">
                  {responses.map((generation) => (
                    <ModelColumn
                      key={generation.clientKey ?? generation.id}
                      generation={generation}
                      suppressWaitingDots={suppressWaitingDots}
                      sharedSearchPhase={sharedSearchState?.phase}
                      hasSharedSearch={Boolean(persistedSharedSearch)}
                      onRetry={isDisabled ? undefined : onRetry}
                      onStop={onStop}
                      onOpenArtifact={onOpenArtifact}
                      onRateResponse={onRateResponse}
                    />
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
