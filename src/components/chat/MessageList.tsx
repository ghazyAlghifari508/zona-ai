import { ReloadIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  type ComponentProps,
  memo,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { AssistantContent } from '@/components/chat/AssistantContent'
import { ProviderIcon } from '@/components/ui/ProviderIcons'
import type { ArtifactPhase } from '@/lib/ai/artifact-stream'
import {
  type ArtifactDescriptor,
  isNativeDocumentKind,
} from '@/lib/artifacts/contracts'
import type { SafeArtifactMention } from '@/lib/artifacts/mentions'
import {
  getChecklistCopyText,
  resolveChecklistDisplay,
} from '@/lib/chat/checklist'
import {
  COMPARE_GUTTER_CLASS,
  COMPARE_MAX_WIDTH_CLASS,
} from '@/lib/chat/compare-card-width'
import type { ResponseActivityState } from '@/lib/chat/response-activity'
import {
  NEUTRAL_RESPONSE_RATING,
  type ResponseRatingState,
} from '@/lib/chat/response-rating'
import type { ArtifactKind } from '@/lib/chat/skills'
import type { ResponsePart } from '@/lib/generative-ui/parts'
import {
  getResponseCopyText,
  hasRenderableResponseContent,
} from '@/lib/generative-ui/parts'
import { getModelProviderName } from '@/lib/models/filter'
import {
  createCompletedSearchStateFromSources,
  type WebSearchActivityState,
} from '@/lib/search/lifecycle'
import {
  buildSourceCitationMap,
  normalizeWebSources,
} from '@/lib/search/sources'
import { ArtifactMentionTokens } from '../artifacts/ArtifactMentionTokens'
import { ArtifactProgress } from './ArtifactProgress'
import { CompareGrid } from './CompareGrid'
import { CompareReadingModeProvider } from './CompareReadingMode'
import { CopyButton } from './CopyButton'
import { DesignArtifactCard } from './DesignArtifactCard'
import { FileCard } from './FileCard'
import { InlineCitationSourcesProvider } from './InlineCitation'
import { InlineError } from './InlineError'
import { InterruptedResponseNotice } from './InterruptedResponseNotice'
import { MarkdownContent } from './MarkdownContent'
import { ResponseActivityIndicator } from './ResponseActivityIndicator'
import {
  ResponseRatingControls,
  ResponseRatingPendingProvider,
} from './ResponseRatingControls'
import { SearchActivity } from './SearchActivity'
import { type CitationSource, SourcePreviews } from './SourcePreviews'
import { findCatalogEntry, useModelCatalog } from './useModelCatalog'

export type ChatMessageArtifact =
  | ArtifactDescriptor
  | {
      kind: ArtifactKind
      attachmentId: string
      fileName: string
      fileSize: number
      mimeType: string
    }

export type ChatMessageArtifactGeneration = {
  id: string
  kind: ArtifactKind
  phase: ArtifactPhase
  section?: string
  assistantText?: string
  errorMessage?: string
  sourceArtifactId?: string
  artifact?: ChatMessageArtifact
}

export type ChatMessage = {
  id: string
  clientKey?: string
  role: 'user' | 'assistant' | 'system'
  content: string
  promptAccepted?: boolean
  artifactMentions?: SafeArtifactMention[]
  modelId?: string
  routerModelId?: string
  routingReason?: string
  streaming?: boolean
  /** This client is consuming the answer's stream right now. */
  liveStream?: boolean
  /** The run was stopped before it finished. */
  cancelled?: boolean
  /** Shown output that the server failed to store. */
  unsaved?: boolean
  contentParts?: ResponsePart[]
  webSources?: CitationSource[]
  searchState?: WebSearchActivityState
  sharedSearchState?: WebSearchActivityState
  activity?: ResponseActivityState
  errorCode?: string
  errorMessage?: string
  onRetry?: () => void
  artifactStatus?: ArtifactPhase
  artifactSection?: string
  artifactKind?: ArtifactKind
  generationRunId?: string
  responseRating?: ResponseRatingState
  artifact?: ChatMessageArtifact
  artifactGenerations?: ChatMessageArtifactGeneration[]
  comparisonRunId?: string
  compareGenerations?: Array<{
    id: string
    clientKey?: string
    serverGenerationId?: string
    responseRating?: ResponseRatingState
    modelId: string
    status: string
    content: string
    contentParts?: ResponsePart[]
    unsaved?: boolean
    reasoningContent?: string | null
    promptTokens?: number | null
    completionTokens?: number | null
    totalTokens?: number | null
    latencyMs?: number | null
    timeToFirstTokenMs?: number | null
    comparisonRunId?: string | null
    messageId?: string
    error?: { message?: string; code?: string } | unknown
    artifact?: ArtifactDescriptor
    artifactPhase?: ArtifactPhase
    artifactSection?: string
    artifactKind?: ArtifactKind
    artifactErrorMessage?: string
    activity?: ResponseActivityState
    webSources?: Array<{
      url: string
      title: string | null
      snippet: string | null
      position: number
      score?: number | null
    }>
  }>
}

function getCopyTextForMessage(content: string): string {
  const display = resolveChecklistDisplay(content, false)
  return display?.status === 'ready'
    ? getChecklistCopyText(display.checklist)
    : getResponseCopyText(content)
}

const SCROLL_UP_DELTA_PX = 2
const FOLLOW_STICKY_TOLERANCE_PX = 24
const FOLLOW_RESUME_THRESHOLD_PX = 48

function getMessageKey(
  message: ChatMessage | undefined,
  fallback: number | string,
): string | number {
  return message ? (message.clientKey ?? message.id) : fallback
}

function getDistanceFromBottom(container: HTMLDivElement): number {
  if (container.clientHeight === 0) return 0
  return Math.max(
    0,
    container.scrollHeight - container.scrollTop - container.clientHeight,
  )
}

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function scrollToBottom(container: HTMLDivElement) {
  const top = container.scrollHeight
  let smooth = false
  if (!prefersReducedMotion() && typeof container.scrollTo === 'function') {
    try {
      container.scrollTo({ top, behavior: 'smooth' })
      smooth = true
    } catch {
      smooth = false
    }
  }
  if (!smooth) container.scrollTop = top
}

function snapToBottom(container: HTMLDivElement) {
  container.scrollTop = container.scrollHeight
}

function getLastMessageScrollSignature(
  message: ChatMessage | undefined,
): string {
  if (!message) return ''
  const compareLen = (message.compareGenerations ?? [])
    .map(
      (gen) =>
        `${gen.content?.length ?? 0}:${gen.contentParts?.length ?? 0}:${gen.status}`,
    )
    .join(',')
  const artifactGenerationState = (message.artifactGenerations ?? [])
    .map(
      (generation) =>
        `${generation.id}:${generation.phase}:${generation.assistantText?.length ?? 0}:${generation.artifact?.attachmentId ?? ''}`,
    )
    .join(',')
  return [
    message.content.length,
    message.content,
    message.contentParts?.length ?? 0,
    message.searchState?.phase ?? '',
    message.sharedSearchState?.phase ?? '',
    message.activity?.phase ?? '',
    message.activity?.reasoningActive ? 'r' : '',
    message.activity?.reasoningObserved ? 'ro' : '',
    message.activity?.toolActive ? 't' : '',
    message.webSources?.length ?? 0,
    compareLen,
    artifactGenerationState,
  ].join('|')
}

function hasNewLocalTurn(
  previousKeys: ReadonlySet<string | number>,
  messages: ChatMessage[],
): boolean {
  const tail = messages.at(-1)
  if (!tail) return false
  const tailKey = getMessageKey(tail, messages.length - 1)
  if (previousKeys.has(tailKey)) return false
  if (tail.role === 'user' || tail.streaming) return true
  const prevTail = messages.at(-2)
  if (!prevTail) return false
  const prevTailKey = getMessageKey(prevTail, messages.length - 2)
  return !previousKeys.has(prevTailKey) && prevTail.role === 'user'
}

export function MessageList({
  responseRatingPendingIds,
  ...props
}: ComponentProps<typeof MessageListView> & {
  responseRatingPendingIds?: ReadonlySet<string>
}) {
  return (
    <CompareReadingModeProvider>
      <ResponseRatingPendingProvider value={responseRatingPendingIds}>
        <MessageListView {...props} />
      </ResponseRatingPendingProvider>
    </CompareReadingModeProvider>
  )
}

function MessageListView({
  messages,
  onRetryGeneration,
  onRateResponse,
  onStopGeneration,
  onRetryArtifact,
  onOpenArtifact,
  onOpenArtifacts,
  scrollRef,
  hasUsedCompareMode,
}: {
  messages: ChatMessage[]
  onRetryGeneration?: (generationId: string) => void
  onRateResponse?: (generationRunId: string, next: ResponseRatingState) => void
  onStopGeneration?: (generationId: string) => void
  onRetryArtifact?: (generationId: string) => void
  onOpenArtifact?: (
    artifact: ArtifactDescriptor | { artifactId: string; versionId: string },
  ) => void
  onOpenArtifacts?: (artifacts: ArtifactDescriptor[]) => void
  scrollRef?: RefObject<HTMLDivElement | null>
  hasUsedCompareMode?: boolean
}) {
  const parentRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const followBottomRef = useRef(true)
  const lastScrollTopRef = useRef(0)
  const previousMessageKeysRef = useRef<Set<string | number> | null>(null)
  const previousLastSignatureRef = useRef<string | null>(null)
  const catalog = useModelCatalog()
  const shouldVirtualize = messages.length > 50
  const lastMessage = messages.at(-1)
  const [scrollMargin, setScrollMargin] = useState(0)

  useLayoutEffect(() => {
    if (!scrollRef) return
    const scrollEl = scrollRef.current
    const listEl = parentRef.current
    if (!scrollEl || !listEl) return
    const top =
      listEl.getBoundingClientRect().top -
      scrollEl.getBoundingClientRect().top +
      scrollEl.scrollTop
    setScrollMargin(top)
  }, [scrollRef])

  const virtualizer = useVirtualizer({
    count: messages.length,
    getItemKey: (index) => getMessageKey(messages[index], index),
    getScrollElement: () => scrollRef?.current ?? parentRef.current,
    estimateSize: () => 80,
    overscan: 5,
    initialRect: { width: 800, height: 600 },
    scrollMargin,
  })

  useEffect(() => {
    const container = scrollRef?.current ?? parentRef.current
    if (!container) return
    lastScrollTopRef.current = container.scrollTop

    const handleScroll = () => {
      const nextScrollTop = container.scrollTop
      const prevScrollTop = lastScrollTopRef.current
      lastScrollTopRef.current = nextScrollTop
      const distance = getDistanceFromBottom(container)
      if (nextScrollTop < prevScrollTop - SCROLL_UP_DELTA_PX) {
        if (distance > FOLLOW_STICKY_TOLERANCE_PX) {
          followBottomRef.current = false
        }
      } else if (distance <= FOLLOW_RESUME_THRESHOLD_PX) {
        followBottomRef.current = true
      }
    }

    container.addEventListener('scroll', handleScroll, { passive: true })
    return () => container.removeEventListener('scroll', handleScroll)
  }, [scrollRef])

  useEffect(() => {
    const container = scrollRef?.current ?? parentRef.current
    const contentEl = contentRef.current
    if (!container || !contentEl || typeof ResizeObserver === 'undefined')
      return

    const observer = new ResizeObserver(() => {
      if (!followBottomRef.current) return
      if (container.clientHeight === 0) return
      if (getDistanceFromBottom(container) <= 1) return
      snapToBottom(container)
      lastScrollTopRef.current = container.scrollTop
    })
    observer.observe(contentEl, { box: 'border-box' })
    observer.observe(container)
    return () => observer.disconnect()
  }, [scrollRef])

  const lastSignature = getLastMessageScrollSignature(lastMessage)
  useEffect(() => {
    const container = scrollRef?.current ?? parentRef.current
    const nextKeys = new Set(
      messages.map((message, index) => getMessageKey(message, index)),
    )
    const prevKeys = previousMessageKeysRef.current
    const prevSignature = previousLastSignatureRef.current
    previousMessageKeysRef.current = nextKeys
    previousLastSignatureRef.current = lastSignature

    if (!container) return

    if (prevKeys === null) {
      if (messages.length > 0) {
        followBottomRef.current = true
        scrollToBottom(container)
        lastScrollTopRef.current = container.scrollTop
      }
      return
    }

    if (hasNewLocalTurn(prevKeys, messages)) {
      followBottomRef.current = true
      scrollToBottom(container)
      lastScrollTopRef.current = container.scrollTop
      return
    }

    if (prevSignature !== lastSignature && followBottomRef.current) {
      snapToBottom(container)
      lastScrollTopRef.current = container.scrollTop
    }
  }, [messages, lastSignature, scrollRef])

  return (
    <div
      ref={parentRef}
      role="log"
      aria-live="polite"
      aria-label="Chat messages"
      data-testid="message-list"
      data-message-count={messages.length}
      className={
        scrollRef
          ? 'min-h-0 min-w-0 flex-1 w-full'
          : 'zona-scroll min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto w-full'
      }
    >
      <div
        ref={contentRef}
        className={`mx-auto w-full transition-[max-width,padding] duration-200 ${
          hasUsedCompareMode
            ? `${COMPARE_MAX_WIDTH_CLASS} ${COMPARE_GUTTER_CLASS}`
            : 'max-w-[860px] px-3 sm:px-4 lg:px-6'
        } pt-2 ${scrollRef ? 'pb-[calc(1rem+var(--chat-composer-overlap,0px))]' : 'pb-6'}`}
      >
        {shouldVirtualize ? (
          <div
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              position: 'relative',
              width: '100%',
            }}
          >
            {virtualizer.getVirtualItems().map((virtualItem) => {
              const message = messages[virtualItem.index]
              return (
                <div
                  key={virtualItem.key}
                  ref={virtualizer.measureElement}
                  data-index={virtualItem.index}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualItem.start}px)`,
                  }}
                >
                  <MessageItem
                    message={message}
                    storageId={String(
                      getMessageKey(message, virtualItem.index),
                    )}
                    containLayout={
                      !message.streaming &&
                      virtualItem.index < messages.length - 2
                    }
                    onRateResponse={onRateResponse}
                    catalog={catalog}
                    onRetryGeneration={onRetryGeneration}
                    onStopGeneration={onStopGeneration}
                    onRetryArtifact={onRetryArtifact}
                    onOpenArtifact={onOpenArtifact}
                    onOpenArtifacts={onOpenArtifacts}
                    hasUsedCompareMode={hasUsedCompareMode}
                  />
                </div>
              )
            })}
          </div>
        ) : (
          <div className="flex flex-col">
            {messages.map((message, index) => (
              <MessageItem
                key={getMessageKey(message, index)}
                message={message}
                storageId={String(getMessageKey(message, index))}
                containLayout={
                  !message.streaming && index < messages.length - 2
                }
                onRateResponse={onRateResponse}
                catalog={catalog}
                onRetryGeneration={onRetryGeneration}
                onStopGeneration={onStopGeneration}
                onRetryArtifact={onRetryArtifact}
                onOpenArtifact={onOpenArtifact}
                onOpenArtifacts={onOpenArtifacts}
                hasUsedCompareMode={hasUsedCompareMode}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

const MessageItem = memo(function MessageItem({
  message,
  storageId,
  containLayout = true,
  catalog,
  onRateResponse,
  onRetryGeneration,
  onStopGeneration,
  onRetryArtifact,
  onOpenArtifact,
  onOpenArtifacts,
  hasUsedCompareMode,
}: {
  message: ChatMessage
  storageId: string
  containLayout?: boolean
  catalog: ReturnType<typeof useModelCatalog>
  onRateResponse?: (generationRunId: string, next: ResponseRatingState) => void
  onRetryGeneration?: (generationId: string) => void
  onStopGeneration?: (generationId: string) => void
  onRetryArtifact?: (generationId: string) => void
  onOpenArtifact?: (
    artifact: ArtifactDescriptor | { artifactId: string; versionId: string },
  ) => void
  onOpenArtifacts?: (artifacts: ArtifactDescriptor[]) => void
  hasUsedCompareMode?: boolean
}) {
  const entry = findCatalogEntry(catalog, message.modelId)
  const normalizedSources = useMemo(() => {
    const raw =
      message.webSources && message.webSources.length > 0
        ? message.webSources
        : (message.searchState?.sources ?? [])
    return raw.length > 0
      ? normalizeWebSources(raw, { preservePositions: true })
      : []
  }, [message.webSources, message.searchState?.sources])
  const citationMap = useMemo(
    () => buildSourceCitationMap(normalizedSources),
    [normalizedSources],
  )
  const effectiveSearchState = useMemo(() => {
    if (message.searchState && message.searchState.phase !== 'idle') {
      return message.searchState
    }
    if (!message.streaming && normalizedSources.length > 0) {
      return createCompletedSearchStateFromSources(normalizedSources, 'single')
    }
    return undefined
  }, [message.searchState, message.streaming, normalizedSources])

  const rowContainClass = containLayout ? 'message-row-contain ' : ''

  if (message.role === 'user') {
    return (
      <div className={`${rowContainClass}flex w-full flex-col items-end py-3`}>
        {message.artifactMentions && message.artifactMentions.length > 0 && (
          <div className="mb-1 flex justify-end">
            <ArtifactMentionTokens
              mentions={message.artifactMentions}
              onOpenArtifact={onOpenArtifact}
            />
          </div>
        )}
        <div className="max-w-[min(78%,680px)] rounded-[20px] rounded-br-[4px] bg-accent px-4 py-2.5 text-[15px] font-normal leading-[1.5] text-white shadow-sm shadow-black/10 whitespace-pre-wrap [overflow-wrap:anywhere]">
          {message.content}
        </div>
      </div>
    )
  }

  if (message.compareGenerations && message.compareGenerations.length > 0) {
    return (
      <div className={`${rowContainClass}mx-auto w-full py-5`}>
        <CompareGrid
          comparisonRun={null}
          generations={message.compareGenerations}
          sharedSearchState={message.sharedSearchState}
          onRetry={onRetryGeneration}
          onRateResponse={onRateResponse}
          onStop={onStopGeneration}
          onOpenArtifact={onOpenArtifact}
          onOpenArtifacts={onOpenArtifacts}
        />
      </div>
    )
  }

  if (
    hasUsedCompareMode &&
    !message.artifact &&
    !message.artifactGenerations?.length &&
    !message.artifactStatus &&
    message.role === 'assistant'
  ) {
    const singleGen = {
      id: message.generationRunId ?? message.id,
      modelId: message.modelId ?? 'auto',
      status: message.streaming
        ? 'streaming'
        : message.cancelled
          ? 'cancelled'
          : message.errorCode || message.errorMessage
            ? 'failed'
            : 'completed',
      content: message.content,
      contentParts: message.contentParts,
      unsaved: message.unsaved,
      error: message.errorMessage
        ? { message: message.errorMessage, code: message.errorCode }
        : undefined,
      webSources: message.webSources,
      activity: message.activity,
      serverGenerationId: message.generationRunId,
      responseRating: message.responseRating,
    }

    return (
      <div className={`${rowContainClass}mx-auto w-full py-5`}>
        <CompareGrid
          comparisonRun={null}
          generations={[singleGen]}
          onRetry={onRetryGeneration}
          onRateResponse={onRateResponse}
          onStop={onStopGeneration}
          onOpenArtifact={onOpenArtifact}
          onOpenArtifacts={onOpenArtifacts}
        />
      </div>
    )
  }

  const responseRatingRunId = message.generationRunId
  const providerName = getModelProviderName(entry, message.modelId)
  const assistantText = [
    message.content,
    ...(message.artifactGenerations ?? []).map(
      (generation) => generation.assistantText,
    ),
  ]
    .filter((text): text is string => Boolean(text))
    .join('\n\n')
  const hasVisibleContent =
    (message.contentParts?.length ?? 0) > 0 ||
    hasRenderableResponseContent(assistantText, Boolean(message.streaming))
  const showResponseActivity =
    !message.artifactStatus && !message.artifactGenerations?.length
  const retryResponse =
    message.onRetry ??
    (onRetryGeneration && message.generationRunId
      ? () => onRetryGeneration(message.generationRunId ?? message.id)
      : undefined)

  return (
    <div className={`${rowContainClass}w-full py-5`}>
      <div className="min-w-0">
        <div className="mb-2 flex items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-hairline bg-pure-white text-ink">
            <ProviderIcon
              provider={entry?.provider ?? 'zona-router'}
              vendor={entry?.vendor}
              iconKey={entry?.iconKey}
              size={17}
            />
          </span>
          <div className="flex flex-col min-w-0">
            <span className="text-[13px] font-bold leading-tight text-ink [overflow-wrap:anywhere]">
              {entry?.displayName ?? 'Model AI'}
            </span>
            <span className="text-[11px] font-medium leading-tight text-stone">
              {providerName}
            </span>
          </div>
        </div>
        <div className="min-w-0 space-y-2 sm:pl-9">
          {effectiveSearchState && (
            <SearchActivity
              state={effectiveSearchState}
              hidePreviewDomains={hasVisibleContent}
            />
          )}
          {showResponseActivity && (
            <ResponseActivityIndicator
              activity={message.activity}
              isActive={Boolean(message.streaming)}
              hasVisibleContent={hasVisibleContent}
              searchPhase={message.searchState?.phase}
              model={entry}
            />
          )}
          {message.artifactStatus && message.artifactStatus !== 'completed' && (
            <>
              <ArtifactProgress
                kind={message.artifactKind ?? message.artifact?.kind ?? 'prd'}
                phase={message.artifactStatus}
                section={message.artifactSection}
                errorMessage={message.errorMessage}
              />
              {message.artifactStatus === 'failed' &&
                message.generationRunId &&
                (message.artifactKind &&
                isNativeDocumentKind(message.artifactKind)
                  ? retryResponse
                  : onRetryArtifact) && (
                  <div className="sm:pl-9">
                    <button
                      type="button"
                      data-testid="artifact-retry-btn"
                      onClick={() => {
                        if (
                          message.artifactKind &&
                          isNativeDocumentKind(message.artifactKind)
                        ) {
                          retryResponse?.()
                          return
                        }
                        const genId = message.generationRunId
                        if (genId) onRetryArtifact?.(genId)
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-pure-white px-3 py-1.5 text-[13px] font-medium text-ink transition-all duration-150 hover:bg-ink/5 active:scale-95"
                    >
                      <HugeiconsIcon
                        icon={ReloadIcon}
                        size={14}
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                      Coba lagi
                    </button>
                  </div>
                )}
            </>
          )}
          {!message.artifactStatus &&
            message.artifactGenerations?.map((generation) => (
              <div key={generation.id}>
                <ArtifactProgress
                  kind={generation.kind}
                  phase={generation.phase}
                  section={generation.section}
                  errorMessage={generation.errorMessage}
                />
                {generation.phase === 'failed' &&
                  !generation.id.startsWith('pending:') &&
                  onRetryArtifact && (
                    <div className="sm:pl-9">
                      <button
                        type="button"
                        data-testid={`artifact-retry-${generation.id}`}
                        onClick={() => onRetryArtifact(generation.id)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-hairline bg-pure-white px-3 py-1.5 text-[13px] font-medium text-ink transition-all duration-150 hover:bg-ink/5 active:scale-95"
                      >
                        <HugeiconsIcon
                          icon={ReloadIcon}
                          size={14}
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                        Coba lagi
                      </button>
                    </div>
                  )}
              </div>
            ))}
          {hasVisibleContent && (
            <InlineCitationSourcesProvider value={citationMap}>
              <AssistantContent
                content={assistantText}
                contentParts={message.contentParts}
                isStreaming={Boolean(message.streaming)}
                storageKey={`msg:${storageId}`}
                modelLabel={entry?.displayName ?? 'Model AI'}
                renderMarkdown={(text) => (
                  <MarkdownContent
                    text={text}
                    trimPartialCitations={Boolean(
                      message.streaming && effectiveSearchState,
                    )}
                  />
                )}
              />
            </InlineCitationSourcesProvider>
          )}
          {message.artifact &&
            (message.artifact.kind === 'design-canvas' ? (
              <DesignArtifactCard
                artifact={message.artifact}
                onOpen={
                  'artifactId' in message.artifact ? onOpenArtifact : undefined
                }
              />
            ) : (
              <FileCard
                artifact={message.artifact}
                onOpen={
                  'artifactId' in message.artifact ? onOpenArtifact : undefined
                }
              />
            ))}
          {!message.artifactStatus &&
            message.artifactGenerations?.map(
              (generation) =>
                generation.artifact &&
                (generation.artifact.kind === 'design-canvas' ? (
                  <DesignArtifactCard
                    key={`${generation.id}:${generation.artifact.attachmentId}`}
                    artifact={generation.artifact}
                    onOpen={
                      'artifactId' in generation.artifact
                        ? onOpenArtifact
                        : undefined
                    }
                  />
                ) : (
                  <FileCard
                    key={`${generation.id}:${generation.artifact.attachmentId}`}
                    artifact={generation.artifact}
                    onOpen={
                      'artifactId' in generation.artifact
                        ? onOpenArtifact
                        : undefined
                    }
                  />
                )),
            )}
          {message.errorMessage &&
            !message.artifactStatus &&
            !message.artifactGenerations?.some(
              (generation) => generation.phase === 'failed',
            ) &&
            (hasVisibleContent && !message.artifactKind ? (
              <InterruptedResponseNotice
                code={message.errorCode}
                unsaved={message.unsaved}
                onRetry={retryResponse}
                retryTestId="interrupted-retry"
              />
            ) : (
              <InlineError
                code={message.errorCode}
                message={message.errorMessage}
                onRetry={
                  message.artifactKind && message.generationRunId
                    ? onRetryArtifact
                      ? () => {
                          const genId = message.generationRunId
                          if (genId) onRetryArtifact(genId)
                        }
                      : undefined
                    : retryResponse
                }
              />
            ))}
          {normalizedSources.length > 0 && (
            <SourcePreviews sources={normalizedSources} />
          )}
          {!message.streaming && assistantText && (
            <div className="flex items-center gap-1 pt-1">
              <CopyButton
                content={getCopyTextForMessage(assistantText)}
                label
                testId={`copy-${message.id}`}
              />
              {onRateResponse &&
                responseRatingRunId &&
                !message.errorCode &&
                (!message.artifact ||
                  isNativeDocumentKind(message.artifact.kind)) &&
                !message.artifactGenerations?.length && (
                  <ResponseRatingControls
                    testId={`response-rating-${responseRatingRunId}`}
                    generationRunId={responseRatingRunId}
                    state={message.responseRating ?? NEUTRAL_RESPONSE_RATING}
                    onChange={(next) =>
                      onRateResponse(responseRatingRunId, next)
                    }
                    className="h-8 w-8"
                  />
                )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
})
