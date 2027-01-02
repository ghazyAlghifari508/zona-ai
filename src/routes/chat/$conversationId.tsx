import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createFileRoute,
  notFound,
  redirect,
  useBlocker,
  useRouter,
  useRouterState,
} from '@tanstack/react-router'
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { ArtifactCanvas } from '@/components/artifacts/ArtifactCanvas'
import { ConversationArtifactLayout } from '@/components/artifacts/ConversationArtifactLayout'
import type { DesignFrameContext } from '@/components/artifacts/design/DesignCanvasPreview'
import { Composer } from '@/components/chat/Composer'
import { ConversationLimitNotice } from '@/components/chat/ConversationLimitNotice'
import {
  ConversationLoadError,
  ConversationLoading,
} from '@/components/chat/ConversationMessageStates'
import { InsufficientCreditsDialog } from '@/components/chat/InsufficientCreditsDialog'
import {
  type ChatMessage,
  type ChatMessageArtifact,
  type ChatMessageArtifactGeneration,
  MessageList,
} from '@/components/chat/MessageList'
import { GlobalNav } from '@/components/layout/GlobalNav'
import { WorkspaceShell } from '@/components/layout/WorkspaceShell'
import {
  type ArtifactStreamEvent,
  createArtifactSseParser,
} from '@/lib/ai/artifact-stream'
import { parseStreamEvent } from '@/lib/ai/multiplex'
import { parseSseDataLine } from '@/lib/ai/sse-hardening'
import { trackAnalyticsEvent } from '@/lib/analytics/analytics'
import { copyStoredArtifactChecklistState } from '@/lib/artifacts/checklist-toggle'
import {
  consumeArtifactEventResponse,
  stopConfirmedCompareGenerations,
  updateArtifactGenerationFromEvent,
} from '@/lib/artifacts/compare-stream'
import type {
  ArtifactDescriptor,
  ArtifactDetail,
  ArtifactSummary,
} from '@/lib/artifacts/contracts'
import {
  artifactDescriptorSchema,
  isNativeDocumentKind,
} from '@/lib/artifacts/contracts'
import {
  type ArtifactMentionDraft,
  type ArtifactMentionInput,
  addOrFocusArtifactMention,
  resolveArtifactDispatch,
} from '@/lib/artifacts/mentions'
import {
  closeArtifactPanel,
  closeArtifactTab,
  createInitialArtifactWorkspace,
  openArtifact,
  rememberArtifactScroll,
  selectArtifactVersion,
} from '@/lib/artifacts/workspace-state'
import {
  COMPARE_GUTTER_CLASS,
  COMPARE_MAX_WIDTH_CLASS,
} from '@/lib/chat/compare-card-width'
import { isCompareSelectionValid } from '@/lib/chat/compare-selection'
import {
  applyPendingResponseRatings,
  applyResponseRatingToMessages,
  conversationMessagesQueryKey,
  findResponseRating,
  getConversationViewState,
  hasActiveGeneration,
  reconcileConversationMessages,
  shouldAcceptServerSnapshot,
  shouldSeedConversationMessages,
} from '@/lib/chat/conversation-messages'
import { resolveConversationModelId } from '@/lib/chat/conversation-model'
import {
  type PendingMessage,
  takePendingMessageForConversation,
} from '@/lib/chat/guest-draft'
import { getAcceptedPromptHistory } from '@/lib/chat/prompt-history'
import {
  applyReasoningStatusEvent,
  applyToolStatusEvent,
  createInitialResponseActivity,
  finalizeResponseActivity,
  parseReasoningStatusEvent,
  parseToolStatusEvent,
  pauseResponseWaitingClock,
  type ResponseActivityState,
  resetResponseWaitingClock,
  transitionResponseActivityOnContent,
} from '@/lib/chat/response-activity'
import {
  isSameResponseRating,
  type ResponseRatingState,
} from '@/lib/chat/response-rating'
import {
  createResponseRatingSync,
  type ResponseRatingSync,
} from '@/lib/chat/response-rating-sync'
import { resolveEnabledSkillId } from '@/lib/chat/skill-availability'
import { getDefaultSkillPreference } from '@/lib/chat/skill-preference'
import { artifactKindForSkill } from '@/lib/chat/skills'
import {
  readStreamTerminal,
  type StreamFailure,
} from '@/lib/chat/stream-terminal'
import type {
  DesignCanvasLayoutPatch,
  SaveDesignSourceInput,
} from '@/lib/design/contracts'
import {
  clearDesignProcessingIfActive,
  type DesignProcessingState,
  isDesignClarificationFollowUp,
  type PendingDesignClarification,
  reduceDesignProcessingState,
} from '@/lib/design/revision-processing'
import { hasResponseOutput, type ResponsePart } from '@/lib/generative-ui/parts'
import {
  appendFallbackPart,
  appendTextPart,
  appendUiSpecPart,
  appendVisualFallbackPart,
  appendVisualSpecPart,
} from '@/lib/generative-ui/parts-state'
import { validateGenerativeUiSpec } from '@/lib/generative-ui/schema'
import { validateVisualizationSpec } from '@/lib/generative-ui/visual-schema'
import { getDefaultModelPreference } from '@/lib/models/preference'
import {
  evaluateConversationLimit,
  isConversationLimitError,
} from '@/lib/pricing/conversation-limits'
import {
  applySearchEvent,
  parseWebSearchStatusEvent,
  transitionSearchPhase,
  type WebSearchActivityState,
} from '@/lib/search/lifecycle'
import { hydrateMessages } from '@/lib/utils/conversation-hydration'
import { humanizeGenerationError } from '@/lib/utils/error-display'
import { clientErrorStatus } from '@/lib/utils/error-status'
import {
  getArtifact,
  listConversationArtifacts,
  saveDesignCanvasLayout,
  saveDesignSource,
} from '@/server/functions/artifacts'
import {
  generateArtifact,
  generateArtifacts,
  generateCompareArtifacts,
  retryGeneration,
  sendCompareMessage,
  sendMessage,
  stopGeneration,
} from '@/server/functions/chat'
import {
  getConversation,
  setConversationMode,
  setConversationModel,
} from '@/server/functions/conversations'
import { getCreditBalanceFn } from '@/server/functions/credits'
import { getMessages } from '@/server/functions/messages'
import { setResponseRatingFn } from '@/server/functions/response-rating'
import { getCurrentSession } from '@/server/functions/session'
import type { RouterContext } from '../__root'

type CompareColumn = NonNullable<ChatMessage['compareGenerations']>[number]

function applyArtifactEventToMessage(
  message: ChatMessage,
  event: ArtifactStreamEvent,
  artifact?: ChatMessageArtifact,
): ChatMessage {
  const generations = [...(message.artifactGenerations ?? [])]
  let index = generations.findIndex(
    (generation) =>
      generation.id === event.generationId ||
      (event.sourceArtifactId &&
        generation.sourceArtifactId === event.sourceArtifactId),
  )
  if (index === -1) {
    index = generations.length
    generations.push({
      id: event.generationId,
      kind: event.kind,
      phase: 'preparing',
      ...(event.sourceArtifactId
        ? { sourceArtifactId: event.sourceArtifactId }
        : {}),
    })
  }
  const current = generations[index]
  let next: ChatMessageArtifactGeneration = {
    ...current,
    id: event.generationId,
    kind: event.kind,
  }
  if (event.type === 'artifact-assistant-text-delta') {
    next = {
      ...next,
      phase: 'generating',
      assistantText: `${next.assistantText ?? ''}${event.text}`,
    }
  } else if (event.type === 'artifact-status') {
    next = {
      ...next,
      phase: event.phase,
      ...(event.section ? { section: event.section } : {}),
      ...(event.message ? { errorMessage: event.message } : {}),
    }
  } else if (event.type === 'artifact-created') {
    next = { ...next, phase: 'completed', artifact }
  } else if (event.type === 'artifact-error') {
    next = {
      ...next,
      phase: 'failed',
      ...(event.message ? { errorMessage: event.message } : {}),
    }
  } else if (event.type === 'artifact-done') {
    next = { ...next, phase: event.status }
  }
  generations[index] = next
  return {
    ...message,
    artifactGenerations: generations,
    ...(event.type === 'artifact-created' && artifact && message.artifactStatus
      ? { artifact }
      : {}),
    ...(event.type === 'artifact-created' ? { artifactKind: event.kind } : {}),
  }
}

function createOptimisticCompareColumn(
  modelId: string,
  activity?: ResponseActivityState,
): CompareColumn {
  const id = crypto.randomUUID()
  return {
    id,
    clientKey: id,
    modelId,
    status: 'streaming',
    content: '',
    activity,
  }
}

const EMPTY_ANSWER_FAILURE: StreamFailure = {
  code: 'ERR-001',
  message: 'Model tidak menghasilkan jawaban akhir. Coba lagi.',
}

type ChatRouteContext = RouterContext & {
  session?: Awaited<ReturnType<typeof getCurrentSession>>
}

type ChatRouteLoadedData = {
  conversation: Awaited<ReturnType<typeof getConversation>>
  persistedMessages: Awaited<ReturnType<typeof getMessages>>
  credit: Awaited<ReturnType<typeof getCreditBalanceFn>>
  session: Awaited<ReturnType<typeof getCurrentSession>>
}

async function loadChatRouteData(
  conversationId: string,
  context: ChatRouteContext,
): Promise<ChatRouteLoadedData> {
  const [conversation, persistedMessages, credit, session] = await Promise.all([
    getConversation({ data: { id: conversationId } }),
    getMessages({ data: { conversationId } }),
    getCreditBalanceFn(),
    context?.session ? Promise.resolve(context.session) : getCurrentSession(),
  ])
  return { conversation, persistedMessages, credit, session }
}

export const Route = createFileRoute('/chat/$conversationId')({
  staleTime: 30_000,
  shouldReload: true,
  beforeLoad: async () => {
    try {
      const session = await getCurrentSession()
      return { session }
    } catch {
      throw redirect({ to: '/auth/sign-in' })
    }
  },
  loader: async ({
    params,
    context,
  }: {
    params: { conversationId: string }
    context: RouterContext & {
      session?: Awaited<ReturnType<typeof getCurrentSession>>
    }
  }) => {
    let loaded: ChatRouteLoadedData
    try {
      loaded = await loadChatRouteData(params.conversationId, context)
    } catch (error) {
      const status = clientErrorStatus(error)
      if (status === 404) throw notFound()
      if (status === 403) {
        throw redirect({
          to: '/error',
          search: { code: '403' },
          statusCode: 403,
        })
      }
      throw error
    }
    const { conversation, persistedMessages, credit, session } = loaded
    const messageQueryKey = conversationMessagesQueryKey(
      params.conversationId,
      session.user.id,
    )
    const hydratedMessages = hydrateMessages(
      persistedMessages as Parameters<typeof hydrateMessages>[0],
    )
    const cachedMessages =
      context.queryClient.getQueryData<ChatMessage[]>(messageQueryKey)
    if (shouldSeedConversationMessages(cachedMessages, hydratedMessages)) {
      context.queryClient.setQueryData(messageQueryKey, hydratedMessages)
    }

    return {
      conversation,
      persistedMessages,
      creditBalance: credit.balance,
      planId: credit.planId,
      entitlement: credit.entitlement,
      user: session.user,
    }
  },
  errorComponent: ConversationError,
  component: ConversationRoute,
})

function ConversationRoute() {
  const { conversationId } = Route.useParams()

  return <ChatThread key={conversationId} />
}

function ConversationError({ reset }: { reset: () => void }) {
  const router = useRouter()

  return (
    <WorkspaceShell>
      <ConversationLoadError
        onRetry={() => {
          void router.invalidate().then(reset)
        }}
      />
    </WorkspaceShell>
  )
}

function ChatThread() {
  const { conversationId } = Route.useParams()
  const {
    conversation,
    persistedMessages,
    creditBalance,
    planId,
    entitlement,
    user,
  } = Route.useLoaderData()
  const navigate = Route.useNavigate()
  const queryClient = useQueryClient()
  const navigationPending = useRouterState({
    select: (state) => state.isLoading,
  })
  const scrollRef = useRef<HTMLDivElement>(null)
  const composerContainerRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const viewport = scrollRef.current
    const composer = composerContainerRef.current
    if (!viewport || !composer) return

    const measure = () => {
      viewport.style.setProperty(
        '--chat-composer-overlap',
        `${composer.getBoundingClientRect().height}px`,
      )
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(composer)
    return () => observer.disconnect()
  }, [])
  const activeConversationRef = useRef(conversationId)
  const forceMessageRefreshRef = useRef(false)
  // Message and generation ids the user stopped on purpose.
  const userStoppedRef = useRef(new Set<string>())
  const messageQueryKey = conversationMessagesQueryKey(conversationId, user.id)
  const [responseRatingNotice, setResponseRatingNotice] = useState<
    string | null
  >(null)
  const [responseRatingPendingIds, setResponseRatingPendingIds] = useState<
    ReadonlySet<string>
  >(() => new Set())
  const [responseRatingSync] = useState<ResponseRatingSync>(() =>
    createResponseRatingSync({
      send: async (generationRunId, state) => {
        const saved = await setResponseRatingFn({
          data: {
            generationRunId,
            rating: state.rating,
            reason: state.reason,
          },
        })
        return { rating: saved.rating, reason: saved.reason }
      },
      apply: (generationRunId, state) => {
        queryClient.setQueryData<ChatMessage[]>(messageQueryKey, (current) =>
          applyResponseRatingToMessages(current ?? [], generationRunId, state),
        )
      },
      onFailure: () => {
        setResponseRatingNotice('Penilaian belum tersimpan. Coba lagi.')
        void queryClient.invalidateQueries({ queryKey: messageQueryKey })
      },
      onPendingChange: setResponseRatingPendingIds,
    }),
  )
  useEffect(() => {
    if (!responseRatingNotice) return
    const timer = setTimeout(() => setResponseRatingNotice(null), 4000)
    return () => clearTimeout(timer)
  }, [responseRatingNotice])
  const messagesQuery = useQuery<ChatMessage[]>({
    queryKey: messageQueryKey,
    queryFn: async () => {
      const requestStartedAt = Date.now()
      const persisted = await getMessages({ data: { conversationId } })
      const hydrated = hydrateMessages(
        persisted as Parameters<typeof hydrateMessages>[0],
      )
      const queryState = queryClient.getQueryState(messageQueryKey)
      if (
        !shouldAcceptServerSnapshot({
          requestStartedAt,
          cacheUpdatedAt: queryState?.dataUpdatedAt,
          force: forceMessageRefreshRef.current,
        })
      ) {
        return (
          queryClient.getQueryData<ChatMessage[]>(messageQueryKey) ?? hydrated
        )
      }
      if (activeConversationRef.current !== conversationId) {
        return []
      }
      const current = queryClient.getQueryData<ChatMessage[]>(messageQueryKey)
      return applyPendingResponseRatings(
        current ? reconcileConversationMessages(hydrated, current) : hydrated,
        responseRatingSync.pendingStates(),
      )
    },
    initialData: () =>
      queryClient.getQueryData<ChatMessage[]>(messageQueryKey) ??
      hydrateMessages(
        persistedMessages as Parameters<typeof hydrateMessages>[0],
      ),
    initialDataUpdatedAt: 0,
    staleTime: 0,
    refetchInterval: (query) =>
      hasActiveGeneration(query.state.data) ? 1500 : false,
  })
  const messages = messagesQuery.data
  const hasAcceptedUserMessageRef = useRef(
    messages.some(
      (message) => message.role === 'user' && message.promptAccepted !== false,
    ),
  )
  const promptHistory = useMemo(
    () => getAcceptedPromptHistory(messages),
    [messages],
  )
  const setMessages = (
    update: ChatMessage[] | ((current: ChatMessage[]) => ChatMessage[]),
  ) => {
    queryClient.setQueryData<ChatMessage[]>(messageQueryKey, (current) =>
      typeof update === 'function' ? update(current ?? []) : update,
    )
  }
  const markPromptAccepted = (messageId: string, compareStarted = false) => {
    const currentMessages =
      queryClient.getQueryData<ChatMessage[]>(messageQueryKey) ?? messages
    const priorAcceptedUserMessage = currentMessages.some(
      (message) =>
        message.id !== messageId &&
        message.role === 'user' &&
        message.promptAccepted !== false,
    )
    if (!hasAcceptedUserMessageRef.current) {
      if (!priorAcceptedUserMessage) {
        trackAnalyticsEvent('chat_started')
      }
      hasAcceptedUserMessageRef.current = true
    }
    if (compareStarted) trackAnalyticsEvent('compare_started')
    setMessages((current) =>
      current.map((message) =>
        message.id === messageId
          ? { ...message, promptAccepted: true }
          : message,
      ),
    )
  }
  const handleRateResponse = (
    generationRunId: string,
    next: ResponseRatingState,
  ) => {
    const current = findResponseRating(
      queryClient.getQueryData<ChatMessage[]>(messageQueryKey),
      generationRunId,
    )
    if (isSameResponseRating(current, next)) return
    responseRatingSync.request(generationRunId, next, current)
  }
  const [artifactWorkspace, setArtifactWorkspace] = useState(() =>
    createInitialArtifactWorkspace(),
  )
  const [artifactPanelExpanded, setArtifactPanelExpanded] = useState(false)
  const artifactSummariesQuery = useQuery({
    queryKey: ['conversation-artifacts', conversationId],
    queryFn: () => listConversationArtifacts({ data: { conversationId } }),
    staleTime: 30_000,
  })
  const artifactDetailQueries = useQueries({
    queries: artifactWorkspace.openArtifactIds.map((artifactId) => ({
      queryKey: ['artifact', artifactId],
      queryFn: () => getArtifact({ data: { artifactId } }),
      staleTime: 30_000,
    })),
  })
  const artifactDetailsById: Record<string, ArtifactDetail> = {}
  const artifactDetailSettledById: Record<string, boolean> = {}
  for (
    let index = 0;
    index < artifactWorkspace.openArtifactIds.length;
    index++
  ) {
    const artifactId = artifactWorkspace.openArtifactIds[index]
    const query = artifactDetailQueries[index]
    const detail = query?.data
    if (detail) artifactDetailsById[artifactId] = detail
    artifactDetailSettledById[artifactId] = Boolean(query && !query.isPending)
  }
  const artifactSummaries = artifactSummariesQuery.data ?? []
  const activeArtifactSummary = artifactSummaries.find(
    (entry) => entry.artifactId === artifactWorkspace.activeArtifactId,
  )
  const nativeArtifactIds = artifactSummaries
    .filter((entry) => isNativeDocumentKind(entry.kind))
    .map((entry) => entry.artifactId)
  const activeArtifactMention =
    activeArtifactSummary && artifactWorkspace.isArtifactPanelOpen
      ? {
          artifactId: activeArtifactSummary.artifactId,
          versionId:
            artifactWorkspace.activeVersionByArtifactId[
              activeArtifactSummary.artifactId
            ] ?? activeArtifactSummary.currentVersionId,
          mode: 'revise' as const,
        }
      : undefined
  const refreshConversationList = () => {
    void queryClient.invalidateQueries({ queryKey: ['conversations'] })
  }
  const refreshCredits = async () => {
    const res = await getCreditBalanceFn()
    setCredits(res.balance)
    setActivePlanId(res.planId)
    setActiveEntitlement(res.entitlement)
  }
  const [isStreaming, setIsStreaming] = useState(false)
  const [generationId, setGenerationId] = useState<string | null>(null)
  const [webSearchToast, setWebSearchToast] = useState(false)
  const [credits, setCredits] = useState(creditBalance)
  const [activePlanId, setActivePlanId] = useState(planId)
  const [activeEntitlement, setActiveEntitlement] = useState(entitlement)
  const [composerDraft, setComposerDraft] = useState('')
  const [designContext, setDesignContext] = useState<DesignFrameContext | null>(
    null,
  )
  const [designDraftPending, setDesignDraftPending] = useState(false)
  const [editingFrames, setEditingFrames] =
    useState<DesignProcessingState>(null)
  const revisionRunTokenRef = useRef(0)
  const [pendingDesignClarification, setPendingDesignClarification] =
    useState<PendingDesignClarification | null>(null)
  const clearRevisionOverlay = (
    runToken: number,
    activeGenId: string | null,
  ) => {
    if (revisionRunTokenRef.current !== runToken) return
    setEditingFrames((current) =>
      clearDesignProcessingIfActive(current, activeGenId),
    )
  }
  const applyRevisionOverlayEvent = (
    runToken: number,
    event: ArtifactStreamEvent,
    activeGenId: string | null,
  ) => {
    if (revisionRunTokenRef.current !== runToken) return
    setEditingFrames((current) =>
      reduceDesignProcessingState(current, event, activeGenId),
    )
  }
  useBlocker({
    shouldBlockFn: () =>
      designDraftPending &&
      !window.confirm('Perubahan desain belum disimpan. Tinggalkan workspace?'),
    enableBeforeUnload: designDraftPending,
  })

  const [upgradeOpen, setUpgradeOpen] = useState(false)
  const [composerMentions, setComposerMentions] = useState<
    ArtifactMentionDraft[]
  >([])
  useEffect(() => {
    setCredits(creditBalance)
    setActivePlanId(planId)
    setActiveEntitlement(entitlement)
  }, [creditBalance, planId, entitlement])
  const handleConversationLimitRejection = ({
    content,
    optimisticIds,
  }: {
    content: string
    optimisticIds: readonly string[]
  }) => {
    const dropSet = new Set(optimisticIds)
    setMessages((prev) => prev.filter((m) => !dropSet.has(m.id)))
    setComposerDraft((current) =>
      current.trim().length === 0 ? content : current,
    )
    void refreshCredits()
    void refreshMessages()
  }
  const userMessageCount = messages.filter((m) => m.role === 'user').length
  const conversationLimit = evaluateConversationLimit({
    planId: activePlanId,
    userMessageCount,
  })
  const showLimitNotice = !isStreaming && conversationLimit.status !== 'normal'
  const limitReached = !isStreaming && conversationLimit.status === 'reached'
  const refreshMessages = async () => {
    if (activeConversationRef.current !== conversationId) return
    forceMessageRefreshRef.current = true
    try {
      await messagesQuery.refetch()
    } finally {
      forceMessageRefreshRef.current = false
    }
    if (activeConversationRef.current !== conversationId) return
    refreshConversationList()
  }

  useEffect(() => {
    activeConversationRef.current = conversationId
    revisionRunTokenRef.current += 1
    setEditingFrames(null)
    setPendingDesignClarification(null)
  }, [conversationId])

  const messageViewState = getConversationViewState({
    messageCount: messages.length,
    isPending: messagesQuery.isPending,
    isError: messagesQuery.isError,
  })

  const handleOpenArtifact = (
    artifact: ArtifactDescriptor | { artifactId: string; versionId: string },
  ) => {
    if (designDraftPending) return
    setArtifactWorkspace((current) =>
      openArtifact(current, {
        artifactId: artifact.artifactId,
        versionId: artifact.versionId,
      }),
    )
  }

  const handleOpenArtifacts = (artifacts: ArtifactDescriptor[]) => {
    if (designDraftPending) return
    setArtifactWorkspace((current) =>
      artifacts.reduce(
        (workspace, artifact) =>
          openArtifact(workspace, {
            artifactId: artifact.artifactId,
            versionId: artifact.versionId,
          }),
        current,
      ),
    )
  }

  const handleAddMentionFromCanvas = (input: {
    artifactId: string
    versionId: string
    mode: 'context' | 'revise'
  }) => {
    const summary = artifactSummaries.find(
      (s) => s.artifactId === input.artifactId,
    )
    if (!summary) return
    const candidate = {
      artifact: summary,
      kindLabel:
        summary.kind === 'prd'
          ? 'Plan'
          : summary.kind === 'agent-skill'
            ? 'Agent Skill'
            : summary.kind === 'checklist'
              ? 'Checklist'
              : summary.kind === 'design-canvas'
                ? 'Design Canvas'
                : summary.kind.toUpperCase(),
      modelDisplayName: summary.modelId,
    }
    const nextState = addOrFocusArtifactMention(
      {
        mentions: composerMentions,
        activeQuery: null,
        selectedIndex: 0,
        feedback: null,
      },
      candidate,
      input.mode,
    )
    setComposerMentions(nextState.mentions)
  }

  const mergeCreatedArtifact = (
    event: Extract<ArtifactStreamEvent, { type: 'artifact-created' }>,
  ) => {
    const descriptor = artifactDescriptorSchema.parse({
      artifactId: event.artifactId,
      versionId: event.versionId,
      attachmentId: event.artifact.attachmentId,
      generationId: event.generationId,
      kind: event.kind,
      title: event.title,
      fileName: event.artifact.fileName,
      fileSize: event.artifact.fileSize,
      mimeType: event.artifact.mimeType,
      version: event.version,
      modelId: event.modelId,
      routerModelId: event.routerModelId,
      ...(event.designMeta ? { designMeta: event.designMeta } : {}),
    })
    const previous = queryClient
      .getQueryData<ArtifactSummary[]>([
        'conversation-artifacts',
        conversationId,
      ])
      ?.find((summary) => summary.artifactId === descriptor.artifactId)
    queryClient.setQueryData<ArtifactSummary[]>(
      ['conversation-artifacts', conversationId],
      (current = []) => {
        const previous = current.find(
          (summary) => summary.artifactId === descriptor.artifactId,
        )
        const summary: ArtifactSummary = {
          artifactId: descriptor.artifactId,
          kind: descriptor.kind,
          title: descriptor.title,
          attachmentId: descriptor.attachmentId,
          fileName: descriptor.fileName,
          fileSize: descriptor.fileSize,
          mimeType: descriptor.mimeType,
          modelId: descriptor.modelId,
          routerModelId: descriptor.routerModelId,
          currentVersionId: descriptor.versionId,
          currentVersion: descriptor.version,
          versionCount: Math.max(
            previous?.versionCount ?? 0,
            descriptor.version,
          ),
          updatedAt: new Date(),
          ...(descriptor.designMeta
            ? { designMeta: descriptor.designMeta }
            : {}),
        }
        return previous
          ? current.map((item) =>
              item.artifactId === descriptor.artifactId ? summary : item,
            )
          : [summary, ...current]
      },
    )
    if (
      descriptor.kind === 'checklist' &&
      previous &&
      previous.currentVersionId !== descriptor.versionId
    ) {
      copyStoredArtifactChecklistState(
        descriptor.artifactId,
        previous.currentVersionId,
        descriptor.versionId,
      )
    }
    void queryClient.invalidateQueries({
      queryKey: ['artifact', descriptor.artifactId],
    })
    handleOpenArtifact(descriptor)
    return descriptor
  }

  const applyCompareArtifactEvent = (
    event: ArtifactStreamEvent,
    updateGeneration: (
      event: Pick<ArtifactStreamEvent, 'generationId' | 'modelId'>,
      update: (
        generation: NonNullable<ChatMessage['compareGenerations']>[number],
      ) => NonNullable<ChatMessage['compareGenerations']>[number],
    ) => void,
  ) => {
    if (event.type === 'artifact-status') {
      updateGeneration(event, (generation) => ({
        ...generation,
        artifactPhase: event.phase,
        artifactSection: event.section,
        artifactKind: event.kind,
        artifactErrorMessage: event.message,
        ...(event.phase === 'failed' || event.phase === 'cancelled'
          ? {
              status: event.phase,
              error:
                event.phase === 'failed'
                  ? { message: event.message, code: 'ERR-016' }
                  : undefined,
            }
          : {}),
      }))
    } else if (event.type === 'artifact-assistant-text-delta') {
      updateGeneration(event, (generation) => ({
        ...generation,
        content: `${generation.content ?? ''}${event.text}`,
        status: 'streaming',
        artifactPhase: 'generating',
        artifactKind: event.kind,
      }))
    } else if (event.type === 'artifact-created') {
      const descriptor = mergeCreatedArtifact(event)
      updateGeneration(event, (generation) => ({
        ...generation,
        artifact: descriptor,
        artifactPhase: 'saving',
        artifactKind: event.kind,
      }))
    } else if (event.type === 'artifact-error') {
      updateGeneration(event, (generation) => ({
        ...generation,
        status: 'failed',
        artifactPhase: 'failed',
        artifactKind: event.kind,
        artifactErrorMessage: event.message,
        error: { message: event.message ?? event.code, code: event.code },
      }))
    } else if (event.type === 'artifact-done') {
      updateGeneration(event, (generation) => ({
        ...generation,
        status: event.status,
        artifactPhase: event.status,
        error:
          event.status === 'failed' && !generation.error
            ? { message: 'Artifact generation failed.', code: 'ERR-016' }
            : generation.error,
      }))
    }
  }

  const hasUsedCompareInitially =
    conversation.mode === 'compare' ||
    messages.some((m) =>
      Boolean(m.compareGenerations && m.compareGenerations.length > 0),
    ) ||
    (
      persistedMessages as Array<{
        generationRuns?: Array<{ comparisonRunId?: string | null }>
      }>
    ).some((m) => m.generationRuns?.some((r) => r.comparisonRunId != null))

  const [mode, setMode] = useState<'normal' | 'compare'>(() =>
    hasUsedCompareInitially ? 'compare' : 'normal',
  )
  const [compareModelIds, setCompareModelIds] = useState<string[]>(() => {
    if (!hasUsedCompareInitially) return []
    for (let index = persistedMessages.length - 1; index >= 0; index -= 1) {
      const runs = (persistedMessages[index].generationRuns ?? []).filter(
        (run) => run.comparisonRunId != null,
      )
      if (runs.length > 0) {
        return Array.from(new Set(runs.map((run) => run.modelId)))
      }
    }
    return []
  })
  const [modelId, setModelId] = useState<string>(() =>
    resolveConversationModelId({
      conversationModelId: conversation.modelId,
      persistedMessages,
      defaultModelId: getDefaultModelPreference(),
    }),
  )
  const modelIdRef = useRef(modelId)
  modelIdRef.current = modelId
  const handleModelChange = (id: string) => {
    trackAnalyticsEvent('model_selected')
    setModelId(id)
    void setConversationModel({
      data: { id: conversationId, modelId: id },
    }).catch(() => {})
  }
  const [skillId, setSkillId] = useState<string>(() =>
    getDefaultSkillPreference(),
  )

  const compareEnabled = mode === 'compare'
  const setCompareEnabled = (enabled: boolean) => {
    const nextMode = enabled ? 'compare' : 'normal'
    setMode(nextMode)
    void setConversationMode({
      data: { id: conversationId, mode: nextMode },
    }).catch(() => {})
  }

  const hasUsedCompareMode =
    mode === 'compare' ||
    conversation.mode === 'compare' ||
    messages.some((m) =>
      Boolean(m.compareGenerations && m.compareGenerations.length > 0),
    ) ||
    hasUsedCompareInitially

  const handleSendArtifact = async (
    content: string,
    modelId: string,
    skillId: string,
    attachmentIds?: string[],
    enableWebSearch?: boolean,
  ) => {
    const kind = artifactKindForSkill(skillId) ?? 'prd'
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      promptAccepted: false,
      content,
    }
    const assistantId = crypto.randomUUID()
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      modelId,
      streaming: true,
      artifactStatus: 'preparing',
      artifactKind: kind,
    }
    setMessages((prev) => [...prev, userMsg, assistantMsg])
    setIsStreaming(true)

    try {
      const response = (await generateArtifact({
        data: {
          conversationId,
          modelId,
          skillId,
          content,
          attachmentIds,
          enableWebSearch: enableWebSearch ?? false,
        },
      })) as Response
      markPromptAccepted(userMsg.id)

      const genId = response.headers.get('X-Generation-Id')
      const routerModelId = response.headers.get('X-Router-Model-Id')
      const routingReason = response.headers.get('X-Routing-Reason')
      if (genId) {
        setGenerationId(genId)
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, generationRunId: genId } : m,
          ),
        )
      }

      refreshConversationList()
      setTimeout(refreshConversationList, 3000)

      if (routerModelId && modelId === 'auto') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  routerModelId,
                  routingReason: routingReason ?? undefined,
                }
              : m,
          ),
        )
      }

      const reader = response.body?.getReader()
      if (!reader) {
        setIsStreaming(false)
        setGenerationId(null)
        void refreshCredits()
        return
      }

      const decoder = new TextDecoder()
      const parser = createArtifactSseParser({
        onEvent: (event) => {
          const descriptor =
            event.type === 'artifact-created'
              ? mergeCreatedArtifact(event)
              : undefined
          setMessages((prev) =>
            prev.map((message) => {
              if (message.id !== assistantId) return message
              const updated = applyArtifactEventToMessage(
                message,
                event,
                descriptor,
              )
              if (event.type === 'artifact-status') {
                return {
                  ...updated,
                  artifactStatus: event.phase,
                  artifactSection: event.section ?? message.artifactSection,
                  errorMessage: event.message ?? message.errorMessage,
                  ...(event.phase === 'failed' || event.phase === 'cancelled'
                    ? { streaming: false }
                    : {}),
                }
              }
              if (event.type === 'artifact-error') {
                return {
                  ...updated,
                  artifactStatus: 'failed',
                  errorMessage: event.message ?? event.code,
                  streaming: false,
                }
              }
              if (event.type === 'artifact-done') {
                return {
                  ...updated,
                  artifactStatus: event.status,
                  streaming: false,
                }
              }
              return updated
            }),
          )
        },
        onError: () =>
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, artifactStatus: 'failed' as const, streaming: false }
                : m,
            ),
          ),
      })

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        parser.push(decoder.decode(value, { stream: true }))
      }
      parser.flush()

      await refreshMessages()
      refreshConversationList()
      void refreshCredits()
    } catch (e) {
      if (isConversationLimitError(e)) {
        handleConversationLimitRejection({
          content,
          optimisticIds: [userMsg.id, assistantId],
        })
        return
      }
      const err = e as Error & { status?: number; code?: string }
      if (err.status === 402 || err.code === 'ERR-019') {
        setUpgradeOpen(true)
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content:
                    'Kredit tidak mencukupi. Silakan top up paket untuk lanjut.',
                  streaming: false,
                  artifactStatus: undefined,
                }
              : m,
          ),
        )
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  artifactStatus: 'failed',
                  errorMessage: humanizeGenerationError(err).userMessage,
                  streaming: false,
                }
              : m,
          ),
        )
      }
    } finally {
      setIsStreaming(false)
      setGenerationId(null)
    }
  }

  const handleSendArtifactRevise = async (
    content: string,
    modelId: string,
    targets: ArtifactMentionInput[],
    contextMentions: ArtifactMentionInput[],
    attachmentIds?: string[],
    enableWebSearch?: boolean,
  ) => {
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      promptAccepted: false,
      content,
      artifactMentions: composerMentions.map((m, idx) => ({
        artifactId: m.artifactId,
        versionId: m.versionId,
        mode: m.mode,
        position: idx,
        title: m.title,
        kind: m.kind,
        version: m.version,
      })),
    }
    const assistantId = crypto.randomUUID()
    const artifactGenerations: NonNullable<ChatMessage['artifactGenerations']> =
      targets.map((target, idx) => {
        const summary = artifactSummaries.find(
          (s) => s.artifactId === target.artifactId,
        )
        return {
          id: `pending:${target.artifactId}:${idx}`,
          kind: summary?.kind ?? 'prd',
          phase: 'preparing',
          sourceArtifactId: target.artifactId,
        }
      })
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      modelId,
      streaming: true,
      artifactGenerations,
      artifactKind: artifactGenerations[0]?.kind,
    }
    setMessages((prev) => [...prev, userMsg, assistantMsg])
    setIsStreaming(true)
    const runToken = ++revisionRunTokenRef.current
    let activeGenId: string | null = null

    try {
      const response = (await generateArtifacts({
        data: {
          conversationId,
          modelId,
          content,
          operation: {
            type: 'revise',
            targets,
            context: contextMentions,
          },
          attachmentIds,
          enableWebSearch: enableWebSearch ?? false,
        },
      })) as Response
      markPromptAccepted(userMsg.id)

      const genId = response.headers.get('X-Generation-Id')
      activeGenId = genId
      if (genId) setGenerationId(genId)
      if (response.headers.get('X-Clarification') === '1') {
        setMessages((prev) =>
          prev.map((message) =>
            message.id === assistantId
              ? {
                  ...message,
                  artifactGenerations: undefined,
                  artifactKind: undefined,
                  liveStream: true,
                }
              : message,
          ),
        )
      }

      refreshConversationList()
      setTimeout(refreshConversationList, 3000)

      const reader = response.body?.getReader()
      if (!reader) throw new Error('Response stream not readable')

      const decoder = new TextDecoder()
      const parser = createArtifactSseParser({
        onEvent: (event) => {
          applyRevisionOverlayEvent(runToken, event, activeGenId)
          if (event.clarification) {
            setMessages((prev) =>
              prev.map((message) => {
                if (message.id !== assistantId) return message
                if (event.type === 'artifact-assistant-text-delta') {
                  return {
                    ...message,
                    artifactGenerations: undefined,
                    artifactKind: undefined,
                    streaming: true,
                    liveStream: true,
                    content: `${message.content}${event.text}`,
                  }
                }
                if (event.type === 'artifact-error') {
                  return {
                    ...message,
                    artifactGenerations: undefined,
                    artifactKind: undefined,
                    streaming: false,
                    liveStream: false,
                    errorCode: event.code,
                    errorMessage: event.message,
                  }
                }
                if (event.type === 'artifact-done') {
                  return {
                    ...message,
                    artifactGenerations: undefined,
                    artifactKind: undefined,
                    streaming: false,
                    liveStream: false,
                    ...(event.status === 'cancelled'
                      ? { cancelled: true }
                      : {}),
                  }
                }
                return message
              }),
            )
            if (
              event.type === 'artifact-done' &&
              event.status === 'completed' &&
              event.sourceArtifactId &&
              event.sourceVersionId
            ) {
              setPendingDesignClarification({
                artifactId: event.sourceArtifactId,
                versionId: event.sourceVersionId,
              })
            }
            return
          }

          if (event.type === 'artifact-created') {
            setPendingDesignClarification(null)
          }
          const descriptor =
            event.type === 'artifact-created'
              ? mergeCreatedArtifact(event)
              : undefined
          setMessages((prev) =>
            prev.map((message) =>
              message.id === assistantId
                ? applyArtifactEventToMessage(message, event, descriptor)
                : message,
            ),
          )
        },
        onError: () => {
          clearRevisionOverlay(runToken, activeGenId)
        },
      })

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        parser.push(decoder.decode(value, { stream: true }))
      }
      parser.flush()
      setMessages((prev) =>
        prev.map((message) =>
          message.id === assistantId
            ? { ...message, streaming: false, liveStream: false }
            : message,
        ),
      )

      await refreshMessages()
      refreshConversationList()
      void refreshCredits()
    } catch (e) {
      clearRevisionOverlay(runToken, activeGenId)
      if (isConversationLimitError(e)) {
        handleConversationLimitRejection({
          content,
          optimisticIds: [userMsg.id, assistantId],
        })
        return
      }
      const err = e as Error & { status?: number; code?: string }
      if (err.status === 402 || err.code === 'ERR-019') {
        setUpgradeOpen(true)
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                errorMessage: humanizeGenerationError(err).userMessage,
                artifactGenerations: (m.artifactGenerations ?? []).map(
                  (generation) =>
                    generation.phase === 'completed' ||
                    generation.phase === 'cancelled'
                      ? generation
                      : {
                          ...generation,
                          phase: 'failed',
                          errorMessage:
                            humanizeGenerationError(err).userMessage,
                        },
                ),
                streaming: false,
              }
            : m,
        ),
      )
    } finally {
      clearRevisionOverlay(runToken, activeGenId)
      setIsStreaming(false)
      setGenerationId(null)
    }
  }

  const handleSendCompareArtifactRevise = async (
    content: string,
    modelIds: string[],
    targets: ArtifactMentionInput[],
    contextMentions: ArtifactMentionInput[],
    attachmentIds?: string[],
    enableWebSearch?: boolean,
  ) => {
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      promptAccepted: false,
      content,
      artifactMentions: composerMentions.map((m, idx) => ({
        artifactId: m.artifactId,
        versionId: m.versionId,
        mode: m.mode,
        position: idx,
        title: m.title,
        kind: m.kind,
        version: m.version,
      })),
    }
    const compareAssistantId = crypto.randomUUID()
    const initialGens = modelIds.map((mid) =>
      createOptimisticCompareColumn(mid),
    )
    const compareMsg: ChatMessage = {
      id: compareAssistantId,
      role: 'assistant',
      content: '',
      streaming: true,
      compareGenerations: initialGens,
    }
    setMessages((prev) => [...prev, userMsg, compareMsg])
    setIsStreaming(true)

    try {
      const response = (await generateCompareArtifacts({
        data: {
          conversationId,
          modelIds,
          content,
          operation: {
            type: 'revise',
            targets,
            context: contextMentions,
          },
          attachmentIds,
          enableWebSearch: enableWebSearch ?? false,
        },
      })) as Response
      markPromptAccepted(userMsg.id, true)

      const reader = response.body?.getReader()
      if (!reader) throw new Error('Response stream not readable')

      const createdArtifacts: ArtifactDescriptor[] = []
      const decoder = new TextDecoder()
      const parser = createArtifactSseParser({
        onEvent: (event) => {
          if (event.type === 'artifact-created') {
            const descriptor = mergeCreatedArtifact(event)
            createdArtifacts.push(descriptor)
          }
        },
        onError: () => {},
      })

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        parser.push(decoder.decode(value, { stream: true }))
      }
      parser.flush()

      if (createdArtifacts.length > 0) {
        handleOpenArtifacts(createdArtifacts)
      }
      await refreshMessages()
      refreshConversationList()
      void refreshCredits()
    } catch (e) {
      if (isConversationLimitError(e)) {
        handleConversationLimitRejection({
          content,
          optimisticIds: [userMsg.id, compareAssistantId],
        })
        return
      }
      const err = e as Error & { status?: number; code?: string }
      if (err.status === 402 || err.code === 'ERR-019') {
        setUpgradeOpen(true)
      }
    } finally {
      setIsStreaming(false)
      setGenerationId(null)
    }
  }

  const handleSend = async (
    content: string,
    modelId: string,
    skillId: string,
    attachmentIds?: string[],
    enableWebSearch?: boolean,
    artifactMentions: ArtifactMentionInput[] = [],
  ) => {
    const dispatch = resolveArtifactDispatch({
      skillId: skillId as Parameters<
        typeof resolveArtifactDispatch
      >[0]['skillId'],
      mentions: artifactMentions,
      content,
      activeArtifact: activeArtifactMention,
      nativeArtifactIds,
    })

    if (dispatch.type === 'artifact-revise') {
      return handleSendArtifactRevise(
        content,
        modelId,
        dispatch.targets,
        dispatch.context,
        attachmentIds,
        enableWebSearch,
      )
    }

    if (dispatch.type === 'artifact-create') {
      setPendingDesignClarification(null)
      return handleSendArtifact(
        content,
        modelId,
        dispatch.skillId,
        attachmentIds,
        enableWebSearch,
      )
    }
    if (
      pendingDesignClarification &&
      skillId === 'none' &&
      !compareEnabled &&
      artifactMentions.length === 0
    ) {
      const targetArtifact = artifactSummaries.find(
        (summary) =>
          summary.artifactId === pendingDesignClarification.artifactId &&
          summary.currentVersionId === pendingDesignClarification.versionId &&
          summary.kind === 'design-canvas',
      )
      const frameIds = targetArtifact?.designMeta?.frameIds ?? []
      if (targetArtifact && isDesignClarificationFollowUp(content, frameIds)) {
        return handleSendArtifactRevise(
          content,
          modelId,
          [
            {
              artifactId: pendingDesignClarification.artifactId,
              versionId: pendingDesignClarification.versionId,
              mode: 'revise',
            },
          ],
          [],
          attachmentIds,
          enableWebSearch,
        )
      }
      setPendingDesignClarification(null)
    }
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      promptAccepted: false,
      content,
      artifactMentions: composerMentions.map((m, idx) => ({
        artifactId: m.artifactId,
        versionId: m.versionId,
        mode: m.mode,
        position: idx,
        title: m.title,
        kind: m.kind,
        version: m.version,
      })),
    }
    const assistantId = crypto.randomUUID()
    let activityState: ResponseActivityState = createInitialResponseActivity(
      Date.now(),
    )
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      modelId,
      streaming: true,
      liveStream: true,
      activity: activityState,
    }
    setMessages((prev) => [...prev, userMsg, assistantMsg])
    setIsStreaming(true)
    // A retry must honour the model the user has since selected; replaying the
    // captured id would resend a model that just failed.
    const resend = () =>
      void handleSend(
        content,
        modelIdRef.current,
        skillId,
        attachmentIds,
        enableWebSearch,
        artifactMentions,
      )
    let accepted = false
    try {
      const response = (await sendMessage({
        data: {
          conversationId,
          modelId,
          skillId,
          content,
          attachmentIds,
          enableWebSearch: enableWebSearch ?? false,
          artifactMentions,
        },
      })) as Response
      accepted = true
      markPromptAccepted(userMsg.id)
      const genId = response.headers.get('X-Generation-Id')
      const routerModelId = response.headers.get('X-Router-Model-Id')
      const routingReason = response.headers.get('X-Routing-Reason')
      const webSearchStatus = response.headers.get('X-Web-Search-Status')
      const legacySearchUnavailable = webSearchStatus === 'unavailable'
      refreshConversationList()
      setTimeout(refreshConversationList, 3000)
      if (genId) {
        setGenerationId(genId)
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, generationRunId: genId } : m,
          ),
        )
      }
      if (routerModelId && modelId === 'auto') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  routerModelId,
                  routingReason: routingReason ?? undefined,
                }
              : m,
          ),
        )
      }
      const reader = response.body?.getReader()
      if (!reader) {
        const text = await response.text()
        const finishedActivity = finalizeResponseActivity(
          activityState,
          text.trim().length > 0 ? 'completed' : 'failed',
        )
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: text,
                  streaming: false,
                  liveStream: false,
                  activity: finishedActivity,
                }
              : m,
          ),
        )
        setIsStreaming(false)
        setGenerationId(null)
        void refreshCredits()
        return
      }
      const decoder = new TextDecoder()
      let fullText = ''
      let streamParts: ResponsePart[] = []
      let receivedArtifact: ArtifactDescriptor | null = null
      let sseBuffer = ''
      let streamError: StreamFailure | null = null
      let streamCancelled = false
      let searchState: WebSearchActivityState | undefined
      let sawSearchStatus = false
      let searchAnalyticsTracked = false
      const advanceSearchToGenerating = () => {
        const next = transitionSearchPhase(searchState, 'generating')
        if (next && next !== searchState) {
          searchState = next
        }
      }
      const processSingleLine = (line: string) => {
        const data = parseSseDataLine(line)
        if (data === null) return
        let delta = data
        try {
          const parsed = JSON.parse(data)
          if (
            parsed &&
            typeof parsed === 'object' &&
            parsed.type === 'search-status'
          ) {
            const event = parseWebSearchStatusEvent(parsed)
            if (event) {
              sawSearchStatus = true
              searchState = applySearchEvent(searchState, event)
              if (event.phase === 'started') {
                if (!searchAnalyticsTracked) {
                  trackAnalyticsEvent('web_search_used')
                  searchAnalyticsTracked = true
                }
                activityState = pauseResponseWaitingClock(activityState)
              } else if (
                event.phase === 'completed' ||
                event.phase === 'empty' ||
                event.phase === 'failed'
              ) {
                activityState = resetResponseWaitingClock(activityState)
              }
              const nextSearchState = searchState
              const nextActivityState = activityState
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        searchState: nextSearchState,
                        activity: nextActivityState,
                        ...(event.phase === 'completed'
                          ? { webSources: event.sources }
                          : {}),
                      }
                    : m,
                ),
              )
            }
            return
          }
          if (
            parsed &&
            typeof parsed === 'object' &&
            parsed.type === 'reasoning-status'
          ) {
            const event = parseReasoningStatusEvent(parsed)
            if (event) {
              activityState = applyReasoningStatusEvent(activityState, event)
              const nextActivityState = activityState
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, activity: nextActivityState }
                    : m,
                ),
              )
            }
            return
          }
          if (
            parsed &&
            typeof parsed === 'object' &&
            parsed.type === 'tool-status'
          ) {
            const event = parseToolStatusEvent(parsed)
            if (event) {
              activityState = applyToolStatusEvent(activityState, event)
              const nextActivityState = activityState
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, activity: nextActivityState }
                    : m,
                ),
              )
            }
            return
          }
          if (
            parsed &&
            typeof parsed === 'object' &&
            parsed.type === 'reasoning-start'
          ) {
            activityState = applyReasoningStatusEvent(activityState, {
              type: 'reasoning-status',
              phase: 'started',
              scope: 'single',
            })
            const nextActivityState = activityState
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, activity: nextActivityState }
                  : m,
              ),
            )
            return
          }
          if (
            parsed &&
            typeof parsed === 'object' &&
            parsed.type === 'reasoning-delta'
          ) {
            const hasText = Boolean(
              (typeof parsed.delta === 'string' && parsed.delta) ||
                (typeof parsed.textDelta === 'string' && parsed.textDelta) ||
                (typeof parsed.text === 'string' && parsed.text),
            )
            if (hasText && !activityState.reasoningActive) {
              activityState = applyReasoningStatusEvent(activityState, {
                type: 'reasoning-status',
                phase: 'started',
                scope: 'single',
              })
              const nextActivityState = activityState
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? { ...m, activity: nextActivityState }
                    : m,
                ),
              )
            }
            return
          }
          if (
            parsed &&
            typeof parsed === 'object' &&
            parsed.type === 'reasoning-end'
          ) {
            activityState = applyReasoningStatusEvent(activityState, {
              type: 'reasoning-status',
              phase: 'completed',
              scope: 'single',
            })
            const nextActivityState = activityState
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, activity: nextActivityState }
                  : m,
              ),
            )
            return
          }
          const terminal =
            parsed && typeof parsed === 'object'
              ? readStreamTerminal(parsed)
              : null
          // A stopped run can still end in an error frame from the provider.
          if (
            terminal === 'cancelled' ||
            (terminal && userStoppedRef.current.has(assistantId))
          ) {
            streamCancelled = true
            activityState =
              finalizeResponseActivity(activityState, 'cancelled') ??
              activityState
            return
          }
          if (terminal) {
            streamError ??= terminal
            activityState =
              finalizeResponseActivity(activityState, 'failed') ?? activityState
            return
          }
          if (parsed.type === 'ui-spec') {
            advanceSearchToGenerating()
            activityState = transitionResponseActivityOnContent(activityState)
            const validated = validateGenerativeUiSpec(parsed.spec)
            streamParts = validated.ok
              ? appendUiSpecPart(streamParts, validated.spec)
              : appendFallbackPart(streamParts)
            const nextSearchState = searchState
            const nextActivityState = activityState
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      contentParts: streamParts,
                      activity: nextActivityState,
                      ...(nextSearchState
                        ? { searchState: nextSearchState }
                        : {}),
                    }
                  : m,
              ),
            )
            return
          }
          if (parsed.type === 'ui-fallback') {
            streamParts = appendFallbackPart(streamParts)
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, contentParts: streamParts } : m,
              ),
            )
            return
          }
          if (parsed.type === 'visual-spec') {
            advanceSearchToGenerating()
            activityState = transitionResponseActivityOnContent(activityState)
            const validated = validateVisualizationSpec(parsed.spec)
            streamParts = validated.ok
              ? appendVisualSpecPart(streamParts, validated.spec)
              : appendVisualFallbackPart(streamParts)
            const nextSearchState = searchState
            const nextActivityState = activityState
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      contentParts: streamParts,
                      activity: nextActivityState,
                      ...(nextSearchState
                        ? { searchState: nextSearchState }
                        : {}),
                    }
                  : m,
              ),
            )
            return
          }
          if (parsed.type === 'visual-fallback') {
            streamParts = appendVisualFallbackPart(streamParts)
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, contentParts: streamParts } : m,
              ),
            )
            return
          }
          if (parsed.type === 'artifact-status') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      artifactKind: parsed.kind,
                      artifactStatus: parsed.phase,
                      ...(parsed.section
                        ? { artifactSection: parsed.section }
                        : {}),
                      ...(parsed.phase === 'failed' && parsed.message
                        ? { errorMessage: parsed.message }
                        : {}),
                    }
                  : m,
              ),
            )
            return
          }
          if (parsed.type === 'artifact-created') {
            const descriptor = mergeCreatedArtifact(
              parsed as Extract<
                ArtifactStreamEvent,
                { type: 'artifact-created' }
              >,
            )
            receivedArtifact = descriptor
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      artifactKind: descriptor.kind,
                      artifactStatus: 'completed',
                      artifact: descriptor,
                    }
                  : m,
              ),
            )
            return
          }
          if (parsed.type === 'artifact-error') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      artifactKind: parsed.kind,
                      artifactStatus: 'failed',
                      errorMessage:
                        parsed.message ?? 'Gagal membuat file dokumen.',
                    }
                  : m,
              ),
            )
            return
          }
          if (parsed.type === 'text-delta' && parsed.delta) delta = parsed.delta
          else if (parsed.textDelta) delta = parsed.textDelta
          else if (typeof parsed === 'string') delta = parsed
          else return
        } catch {
          delta = data
        }
        advanceSearchToGenerating()
        activityState = transitionResponseActivityOnContent(activityState)
        fullText += delta
        streamParts = appendTextPart(streamParts, delta)
        const nextSearchState = searchState
        const nextActivityState = activityState
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: fullText,
                  contentParts: streamParts,
                  activity: nextActivityState,
                  ...(nextSearchState ? { searchState: nextSearchState } : {}),
                }
              : m,
          ),
        )
      }
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        sseBuffer += decoder.decode(value, { stream: true })
        const lines = sseBuffer.split('\n')
        sseBuffer = lines.pop() ?? ''
        for (const line of lines) {
          processSingleLine(line)
        }
      }
      sseBuffer += decoder.decode()
      if (sseBuffer.trim()) {
        const remaining = sseBuffer.split('\n')
        for (const line of remaining) {
          processSingleLine(line)
        }
      }
      if (legacySearchUnavailable && !sawSearchStatus) {
        setWebSearchToast(true)
        setTimeout(() => setWebSearchToast(false), 3000)
      }
      const finalizedSearchState = transitionSearchPhase(
        searchState,
        'completed',
      )
      const hasOutput =
        hasResponseOutput({
          content: fullText,
          contentParts: streamParts,
        }) || Boolean(receivedArtifact)
      // Stopping is intentional: it never reads as a provider failure.
      const stopped = streamCancelled || userStoppedRef.current.has(assistantId)
      const failure = stopped
        ? null
        : ((streamError as StreamFailure | null) ??
          (hasOutput ? null : EMPTY_ANSWER_FAILURE))
      const finalizedActivity = finalizeResponseActivity(
        activityState,
        stopped ? 'cancelled' : failure ? 'failed' : 'completed',
      )
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                content: hasOutput ? fullText : '',
                contentParts: hasOutput ? streamParts : undefined,
                streaming: false,
                liveStream: false,
                activity: finalizedActivity,
                ...(finalizedSearchState
                  ? { searchState: finalizedSearchState }
                  : {}),
                ...(stopped ? { cancelled: true } : {}),
                ...(failure
                  ? {
                      errorCode: failure.code,
                      errorMessage: failure.message,
                      onRetry: resend,
                    }
                  : {}),
              }
            : m,
        ),
      )
      // Without output there is nothing to sync, and the local error is final.
      if (hasOutput || stopped) await refreshMessages()
      refreshConversationList()
      void refreshCredits()
    } catch (e) {
      if (isConversationLimitError(e)) {
        handleConversationLimitRejection({
          content,
          optimisticIds: [userMsg.id, assistantId],
        })
        return
      }
      const err = e as Error & { status?: number; code?: string }
      const stopped = userStoppedRef.current.has(assistantId)
      const outOfCredits = err.status === 402 || err.code === 'ERR-019'
      const premiumLocked = err.code === 'ERR-022'
      if (outOfCredits) setUpgradeOpen(true)
      const userMessage = premiumLocked
        ? 'Model ini hanya tersedia untuk paket Pro atau Ultra. Buka halaman harga untuk upgrade.'
        : humanizeGenerationError(err).userMessage
      const retry = () => {
        // A request the server never took leaves no turn to keep.
        if (!accepted) {
          setMessages((current) =>
            current.filter(
              (item) => item.id !== userMsg.id && item.id !== assistantId,
            ),
          )
        }
        resend()
      }
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== assistantId) return m
          const settled = {
            ...m,
            streaming: false,
            liveStream: false,
            activity: finalizeResponseActivity(
              m.activity,
              stopped ? 'cancelled' : 'failed',
            ),
          }
          if (stopped) return { ...settled, cancelled: true }
          if (outOfCredits) {
            return {
              ...settled,
              content:
                'Kredit tidak mencukupi. Silakan top up paket untuk lanjut.',
            }
          }
          // ERR-007: the connection dropped after part of the answer arrived.
          return {
            ...settled,
            errorCode:
              err.code ?? (hasResponseOutput(m) ? 'ERR-007' : undefined),
            errorMessage: userMessage,
            ...(premiumLocked ? {} : { onRetry: retry }),
          }
        }),
      )
      if (accepted) {
        await refreshMessages().catch(() => {})
        void refreshCredits()
      }
    } finally {
      setIsStreaming(false)
      setGenerationId(null)
    }
  }

  const handleSendCompareArtifact = async (
    content: string,
    modelIds: string[],
    skillId: string,
    attachmentIds?: string[],
    enableWebSearch?: boolean,
  ) => {
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      promptAccepted: false,
      content,
    }
    const compareAssistantId = crypto.randomUUID()
    const compareMsg: ChatMessage = {
      id: compareAssistantId,
      role: 'assistant',
      content: '',
      streaming: true,
      compareGenerations: modelIds.map((selectedModelId) =>
        createOptimisticCompareColumn(selectedModelId),
      ),
    }
    setMessages((current) => [...current, userMsg, compareMsg])
    setIsStreaming(true)

    const updateGeneration = (
      event: Pick<ArtifactStreamEvent, 'generationId' | 'modelId'>,
      update: (
        generation: NonNullable<ChatMessage['compareGenerations']>[number],
      ) => NonNullable<ChatMessage['compareGenerations']>[number],
    ) => {
      setMessages((current) =>
        current.map((message) =>
          message.id === compareAssistantId && message.compareGenerations
            ? {
                ...message,
                compareGenerations: updateArtifactGenerationFromEvent(
                  message.compareGenerations,
                  event,
                  update,
                ),
              }
            : message,
        ),
      )
    }

    try {
      const response = await generateCompareArtifacts({
        data: {
          conversationId,
          modelIds,
          content,
          operation: { type: 'create', skillId },
          attachmentIds,
          enableWebSearch: enableWebSearch ?? false,
        },
      })
      markPromptAccepted(userMsg.id, true)
      refreshConversationList()
      setTimeout(refreshConversationList, 3000)

      const reader = response.body?.getReader()
      if (!reader) {
        throw new Error('Artifact comparison stream is unavailable.')
      }
      const decoder = new TextDecoder()
      const parser = createArtifactSseParser({
        onEvent: (event) => applyCompareArtifactEvent(event, updateGeneration),
        onError: () => {},
      })

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        parser.push(decoder.decode(value, { stream: true }))
      }
      parser.flush()
      setMessages((current) =>
        current.map((message) =>
          message.id === compareAssistantId
            ? { ...message, streaming: false }
            : message,
        ),
      )
      await refreshMessages()
      void queryClient.invalidateQueries({
        queryKey: ['conversation-artifacts', conversationId],
      })
      refreshConversationList()
      void refreshCredits()
    } catch (error) {
      if (isConversationLimitError(error)) {
        handleConversationLimitRejection({
          content,
          optimisticIds: [userMsg.id, compareAssistantId],
        })
        return
      }
      const failure = error instanceof Error ? error.message : 'Unknown error'
      setMessages((current) =>
        current.map((message) =>
          message.id === compareAssistantId
            ? {
                ...message,
                streaming: false,
                compareGenerations: message.compareGenerations?.map(
                  (generation) =>
                    generation.status === 'streaming'
                      ? {
                          ...generation,
                          status: 'failed',
                          error: { message: failure, code: 'ERR-016' },
                        }
                      : generation,
                ),
              }
            : message,
        ),
      )
    } finally {
      setIsStreaming(false)
    }
  }

  const handleSendCompare = async (
    content: string,
    modelIds: string[],
    skillId: string,
    attachmentIds?: string[],
    enableWebSearch?: boolean,
    artifactMentions: ArtifactMentionInput[] = [],
  ) => {
    if (!isCompareSelectionValid(modelIds)) return
    setMode('compare')
    void setConversationMode({
      data: { id: conversationId, mode: 'compare' },
    }).catch(() => {})

    const dispatch = resolveArtifactDispatch({
      skillId: skillId as Parameters<
        typeof resolveArtifactDispatch
      >[0]['skillId'],
      mentions: artifactMentions,
      content,
      activeArtifact: activeArtifactMention,
      nativeArtifactIds,
    })

    if (dispatch.type === 'artifact-revise') {
      return handleSendCompareArtifactRevise(
        content,
        modelIds,
        dispatch.targets,
        dispatch.context,
        attachmentIds,
        enableWebSearch,
      )
    }

    if (dispatch.type === 'artifact-create') {
      return handleSendCompareArtifact(
        content,
        modelIds,
        dispatch.skillId,
        attachmentIds,
        enableWebSearch,
      )
    }
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      promptAccepted: false,
      content,
      artifactMentions: composerMentions.map((m, idx) => ({
        artifactId: m.artifactId,
        versionId: m.versionId,
        mode: m.mode,
        position: idx,
        title: m.title,
        kind: m.kind,
        version: m.version,
      })),
    }
    const compareAssistantId = crypto.randomUUID()
    const compareStartedAt = Date.now()
    const initialGens = modelIds.map((mid) =>
      createOptimisticCompareColumn(
        mid,
        createInitialResponseActivity(compareStartedAt),
      ),
    )
    const compareMsg: ChatMessage = {
      id: compareAssistantId,
      role: 'assistant',
      content: '',
      streaming: true,
      liveStream: true,
      compareGenerations: initialGens,
    }
    setMessages((prev) => [...prev, userMsg, compareMsg])
    setIsStreaming(true)
    let accepted = false

    // A column keeps a terminal status it already reached; the rest are judged
    // by the output they received.
    const settleColumn = (
      column: CompareColumn,
      activity: ResponseActivityState | undefined,
    ): CompareColumn => {
      if (column.status === 'failed') {
        return {
          ...column,
          activity: finalizeResponseActivity(activity, 'failed'),
        }
      }
      if (
        column.status === 'cancelled' ||
        userStoppedRef.current.has(column.serverGenerationId ?? column.id)
      ) {
        return {
          ...column,
          status: 'cancelled',
          activity: finalizeResponseActivity(activity, 'cancelled'),
        }
      }
      if (!hasResponseOutput(column) && !column.artifact) {
        return {
          ...column,
          status: 'failed',
          activity: finalizeResponseActivity(activity, 'failed'),
          error: EMPTY_ANSWER_FAILURE,
        }
      }
      return {
        ...column,
        status: 'completed',
        activity: finalizeResponseActivity(activity, 'completed'),
      }
    }

    const updateCompareGen = (
      updater: (
        gens: NonNullable<ChatMessage['compareGenerations']>,
      ) => NonNullable<ChatMessage['compareGenerations']>,
    ) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === compareAssistantId && m.compareGenerations
            ? { ...m, compareGenerations: updater(m.compareGenerations) }
            : m,
        ),
      )
    }

    try {
      const response = (await sendCompareMessage({
        data: {
          conversationId,
          modelIds,
          skillId,
          content,
          attachmentIds,
          enableWebSearch: enableWebSearch ?? false,
          artifactMentions,
        },
      })) as Response
      accepted = true
      markPromptAccepted(userMsg.id, true)
      const comparisonRunId = response.headers.get('X-Comparison-Id')
      if (comparisonRunId) {
        setMessages((current) =>
          current.map((message) =>
            message.id === compareAssistantId
              ? { ...message, comparisonRunId }
              : message,
          ),
        )
      }

      const legacyCompareSearchUnavailable =
        response.headers.get('X-Web-Search-Status') === 'unavailable'
      refreshConversationList()
      setTimeout(refreshConversationList, 3000)

      const reader = response.body?.getReader()
      if (!reader) {
        const text = await response.text()
        updateCompareGen((gens) =>
          gens.map((g) => ({ ...g, content: text, status: 'completed' })),
        )
        setMessages((prev) =>
          prev.map((m) =>
            m.id === compareAssistantId
              ? { ...m, streaming: false, liveStream: false }
              : m,
          ),
        )
        setIsStreaming(false)
        return
      }

      const decoder = new TextDecoder()
      let buffer = ''
      let sharedSearchState: WebSearchActivityState | undefined
      let sawCompareSearchStatus = false
      let compareSearchAnalyticsTracked = false
      const genIdToIndex = new Map<string, number>()
      const modelStats = new Map<
        string,
        {
          eventTypes: Set<string>
          hasReasoning: boolean
          hasText: boolean
          finishReason: string | null
        }
      >()
      const modelActivities = modelIds.map(() =>
        createInitialResponseActivity(compareStartedAt),
      )
      for (const mid of modelIds) {
        modelStats.set(mid, {
          eventTypes: new Set<string>(),
          hasReasoning: false,
          hasText: false,
          finishReason: null,
        })
      }

      const processComparePart = (part: string) => {
        const lines = part.split('\n')
        for (const line of lines) {
          const jsonStr = parseSseDataLine(line)
          if (jsonStr === null) continue
          try {
            const raw = JSON.parse(jsonStr)
            const event = parseStreamEvent(raw)
            if (event.type === 'search-status') {
              sawCompareSearchStatus = true
              sharedSearchState = applySearchEvent(sharedSearchState, event)
              const nextShared = sharedSearchState
              if (event.phase === 'started') {
                if (!compareSearchAnalyticsTracked) {
                  trackAnalyticsEvent('web_search_used')
                  compareSearchAnalyticsTracked = true
                }
                for (let idx = 0; idx < modelActivities.length; idx += 1) {
                  modelActivities[idx] = pauseResponseWaitingClock(
                    modelActivities[idx],
                  )
                }
              } else if (
                event.phase === 'completed' ||
                event.phase === 'empty' ||
                event.phase === 'failed'
              ) {
                for (let idx = 0; idx < modelActivities.length; idx += 1) {
                  modelActivities[idx] = resetResponseWaitingClock(
                    modelActivities[idx],
                  )
                }
              }
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === compareAssistantId
                    ? {
                        ...m,
                        sharedSearchState: nextShared,
                        compareGenerations: m.compareGenerations?.map(
                          (g, i) => ({
                            ...g,
                            activity: modelActivities[i] ?? g.activity,
                            ...(event.phase === 'completed'
                              ? { webSources: event.sources }
                              : {}),
                          }),
                        ),
                      }
                    : m,
                ),
              )
              continue
            }
            const s = modelStats.get(event.modelId)
            const modelIndex = modelIds.indexOf(event.modelId)
            const knownIndex = genIdToIndex.get(event.generationId)
            if (
              modelIndex === -1 ||
              (knownIndex !== undefined && knownIndex !== modelIndex)
            )
              continue
            if (knownIndex === undefined) {
              genIdToIndex.set(event.generationId, modelIndex)
              updateCompareGen((gens) =>
                gens.map((g, i) =>
                  i === modelIndex && !g.serverGenerationId
                    ? {
                        ...g,
                        clientKey: g.clientKey ?? g.id,
                        id: event.generationId,
                        serverGenerationId: event.generationId,
                      }
                    : g,
                ),
              )
            }

            if (event.type === 'generation-start') {
              const nextShared = transitionSearchPhase(
                sharedSearchState,
                'generating',
              )
              if (nextShared && nextShared !== sharedSearchState) {
                sharedSearchState = nextShared
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === compareAssistantId
                      ? { ...m, sharedSearchState: nextShared }
                      : m,
                  ),
                )
              }
              if (s) s.eventTypes.add('generation-start')
              updateCompareGen((gens) =>
                gens.map((g, i) =>
                  i === modelIndex
                    ? { ...g, activity: modelActivities[modelIndex] }
                    : g,
                ),
              )
            } else if (event.type === 'reasoning-status') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                modelActivities[idx] = applyReasoningStatusEvent(
                  modelActivities[idx],
                  event,
                )
                const nextActivity = modelActivities[idx]
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === idx ? { ...g, activity: nextActivity } : g,
                  ),
                )
              }
            } else if (event.type === 'tool-status') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                modelActivities[idx] = applyToolStatusEvent(
                  modelActivities[idx],
                  event,
                )
                const nextActivity = modelActivities[idx]
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === idx ? { ...g, activity: nextActivity } : g,
                  ),
                )
              }
            } else if (event.type === 'reasoning-start') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                modelActivities[idx] = applyReasoningStatusEvent(
                  modelActivities[idx],
                  {
                    type: 'reasoning-status',
                    phase: 'started',
                    scope: 'compare',
                  },
                )
                const nextActivity = modelActivities[idx]
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === idx ? { ...g, activity: nextActivity } : g,
                  ),
                )
              }
            } else if (event.type === 'reasoning-end') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                modelActivities[idx] = applyReasoningStatusEvent(
                  modelActivities[idx],
                  {
                    type: 'reasoning-status',
                    phase: 'completed',
                    scope: 'compare',
                  },
                )
                const nextActivity = modelActivities[idx]
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === idx ? { ...g, activity: nextActivity } : g,
                  ),
                )
              }
            } else if (event.type === 'reasoning-delta') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                if (s) {
                  s.hasReasoning = true
                  s.eventTypes.add('reasoning-delta')
                }
                if (!modelActivities[idx]?.reasoningActive) {
                  modelActivities[idx] = applyReasoningStatusEvent(
                    modelActivities[idx],
                    {
                      type: 'reasoning-status',
                      phase: 'started',
                      scope: 'compare',
                    },
                  )
                }
                const nextActivity = modelActivities[idx]
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === idx
                      ? {
                          ...g,
                          activity: nextActivity,
                          reasoningContent:
                            (g.reasoningContent ?? '') + event.text,
                        }
                      : g,
                  ),
                )
              }
            } else if (event.type === 'text-delta') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                if (s) {
                  s.hasText = true
                  s.eventTypes.add('text-delta')
                }
                modelActivities[idx] = transitionResponseActivityOnContent(
                  modelActivities[idx],
                )
                const nextActivity = modelActivities[idx]
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === idx
                      ? {
                          ...g,
                          activity: nextActivity,
                          content: (g.content ?? '') + event.text,
                          contentParts: appendTextPart(
                            g.contentParts ?? [],
                            event.text,
                          ),
                        }
                      : g,
                  ),
                )
              }
            } else if (event.type === 'ui-spec') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                modelActivities[idx] = transitionResponseActivityOnContent(
                  modelActivities[idx],
                )
                const nextActivity = modelActivities[idx]
                const validated = validateGenerativeUiSpec(event.spec)
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === idx
                      ? {
                          ...g,
                          activity: nextActivity,
                          contentParts: validated.ok
                            ? appendUiSpecPart(
                                g.contentParts ?? [],
                                validated.spec,
                              )
                            : appendFallbackPart(g.contentParts ?? []),
                        }
                      : g,
                  ),
                )
              }
            } else if (event.type === 'ui-fallback') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === idx
                      ? {
                          ...g,
                          contentParts: appendFallbackPart(
                            g.contentParts ?? [],
                          ),
                        }
                      : g,
                  ),
                )
              }
            } else if (event.type === 'visual-spec') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                modelActivities[idx] = transitionResponseActivityOnContent(
                  modelActivities[idx],
                )
                const nextActivity = modelActivities[idx]
                const validated = validateVisualizationSpec(event.spec)
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === idx
                      ? {
                          ...g,
                          activity: nextActivity,
                          contentParts: validated.ok
                            ? appendVisualSpecPart(
                                g.contentParts ?? [],
                                validated.spec,
                              )
                            : appendVisualFallbackPart(g.contentParts ?? []),
                        }
                      : g,
                  ),
                )
              }
            } else if (event.type === 'visual-fallback') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === idx
                      ? {
                          ...g,
                          contentParts: appendVisualFallbackPart(
                            g.contentParts ?? [],
                          ),
                        }
                      : g,
                  ),
                )
              }
            } else if (event.type === 'artifact-status') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === idx
                      ? {
                          ...g,
                          artifactKind: event.kind,
                          artifactPhase: event.phase,
                          artifactSection: event.section,
                          artifactErrorMessage: event.message,
                        }
                      : g,
                  ),
                )
              }
            } else if (event.type === 'artifact-created') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                const descriptor = mergeCreatedArtifact(event)
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === idx
                      ? {
                          ...g,
                          artifact: descriptor,
                          artifactKind: descriptor.kind,
                          artifactPhase: 'completed',
                        }
                      : g,
                  ),
                )
              }
            } else if (event.type === 'artifact-error') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === idx
                      ? {
                          ...g,
                          artifactKind: event.kind,
                          artifactPhase: 'failed',
                          artifactErrorMessage: event.message,
                        }
                      : g,
                  ),
                )
              }
            } else if (event.type === 'artifact-done') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === idx
                      ? {
                          ...g,
                          artifactPhase: event.status,
                        }
                      : g,
                  ),
                )
              }
            } else if (event.type === 'generation-finish') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                if (s) {
                  s.finishReason = event.finishReason
                  s.eventTypes.add('generation-finish')
                }
                updateCompareGen((gens) =>
                  gens.map((g, i) => {
                    if (i !== idx) return g
                    const settled = settleColumn(g, modelActivities[idx])
                    if (settled.activity) {
                      modelActivities[idx] = settled.activity
                    }
                    return settled
                  }),
                )
              }
            } else if (event.type === 'abort') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                const nextActivity = finalizeResponseActivity(
                  modelActivities[idx],
                  'cancelled',
                )
                if (nextActivity) modelActivities[idx] = nextActivity
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === idx
                      ? { ...g, status: 'cancelled', activity: nextActivity }
                      : g,
                  ),
                )
              }
            } else if (event.type === 'generation-error') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                if (s) s.eventTypes.add('generation-error')
                const nextActivity = finalizeResponseActivity(
                  modelActivities[idx],
                  'failed',
                )
                if (nextActivity) modelActivities[idx] = nextActivity
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === idx
                      ? {
                          ...g,
                          status: 'failed',
                          activity: nextActivity,
                          error: { message: event.error, code: event.code },
                        }
                      : g,
                  ),
                )
              }
            } else if (event.type === 'usage') {
              const idx =
                genIdToIndex.get(event.generationId) ??
                modelIds.indexOf(event.modelId)
              if (idx !== -1) {
                if (s) s.eventTypes.add('usage')
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === idx
                      ? {
                          ...g,
                          promptTokens: event.promptTokens,
                          completionTokens: event.completionTokens,
                          totalTokens: event.totalTokens,
                        }
                      : g,
                  ),
                )
              }
            }
          } catch {}
        }
      }

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const parts = buffer.split('\n\n')
        buffer = parts.pop() ?? ''
        for (const part of parts) {
          processComparePart(part)
        }
      }
      buffer += decoder.decode()
      if (buffer.trim()) {
        const parts = buffer.split('\n\n')
        for (const part of parts) {
          if (part.trim()) processComparePart(part)
        }
      }

      if (legacyCompareSearchUnavailable && !sawCompareSearchStatus) {
        setWebSearchToast(true)
        setTimeout(() => setWebSearchToast(false), 3000)
      }
      const finalizedSharedSearch = transitionSearchPhase(
        sharedSearchState,
        'completed',
      )

      setMessages((prev) =>
        prev.map((m) =>
          m.id === compareAssistantId
            ? {
                ...m,
                streaming: false,
                liveStream: false,
                ...(finalizedSharedSearch
                  ? { sharedSearchState: finalizedSharedSearch }
                  : {}),
                compareGenerations: m.compareGenerations?.map((g, i) =>
                  settleColumn(g, modelActivities[i] ?? g.activity),
                ),
              }
            : m,
        ),
      )

      for (const [mId, s] of modelStats.entries()) {
        console.info(
          `[CLIENT_STREAM_METRICS] modelId=${mId} eventTypes=${Array.from(s.eventTypes).join(',')} receivedReasoning=${s.hasReasoning} receivedText=${s.hasText} finishReason=${s.finishReason ?? 'none'}`,
        )
      }

      await refreshMessages()
      refreshConversationList()
      void refreshCredits()
    } catch (e) {
      if (isConversationLimitError(e)) {
        handleConversationLimitRejection({
          content,
          optimisticIds: [userMsg.id, compareAssistantId],
        })
        return
      }
      const err = e as Error & { status?: number; code?: string }
      const errorContent =
        err.status === 402 || err.code === 'ERR-019'
          ? 'Kredit tidak mencukupi'
          : humanizeGenerationError(err).userMessage
      if (err.status === 402 || err.code === 'ERR-019') {
        setUpgradeOpen(true)
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === compareAssistantId
            ? {
                ...m,
                streaming: false,
                liveStream: false,
                compareGenerations: m.compareGenerations?.map((g) => {
                  if (g.status !== 'streaming') return g
                  if (
                    userStoppedRef.current.has(g.serverGenerationId ?? g.id)
                  ) {
                    return settleColumn(g, g.activity)
                  }
                  return {
                    ...g,
                    status: 'failed',
                    activity: finalizeResponseActivity(g.activity, 'failed'),
                    error: {
                      message: errorContent,
                      code:
                        err.code ??
                        (hasResponseOutput(g) ? 'ERR-007' : 'ERR-001'),
                    },
                  }
                }),
              }
            : m,
        ),
      )
      if (accepted) {
        await refreshMessages().catch(() => {})
        void refreshCredits()
      }
    } finally {
      setIsStreaming(false)
    }
  }

  const sendPendingMessage = useEffectEvent((pending: PendingMessage) => {
    setModelId(pending.modelId)
    const pendingSkillId = resolveEnabledSkillId(pending.skillId)
    setSkillId(pendingSkillId)
    if (pending.modelIds && pending.modelIds.length >= 2) {
      setMode('compare')
      setCompareModelIds(pending.modelIds)
      void handleSendCompare(
        pending.content,
        pending.modelIds,
        pendingSkillId,
        pending.attachmentIds,
        pending.enableWebSearch,
        pending.artifactMentions as ArtifactMentionInput[] | undefined,
      )
      return
    }
    void handleSend(
      pending.content,
      pending.modelId,
      pendingSkillId,
      pending.attachmentIds,
      pending.enableWebSearch,
      pending.artifactMentions as ArtifactMentionInput[] | undefined,
    )
  })

  useEffect(() => {
    const pending = takePendingMessageForConversation(conversationId)
    if (pending) sendPendingMessage(pending)
  }, [conversationId])

  const handleStop = async () => {
    // Marked before the request: the stream can end while it is in flight.
    for (const message of messages) {
      if (!message.streaming) continue
      userStoppedRef.current.add(message.id)
      for (const column of message.compareGenerations ?? []) {
        if (column.serverGenerationId) {
          userStoppedRef.current.add(column.serverGenerationId)
        }
      }
    }
    const streamingCompareMsg = messages.find(
      (m) =>
        m.streaming && m.compareGenerations && m.compareGenerations.length > 0,
    )
    if (streamingCompareMsg?.compareGenerations) {
      const stopResult = await stopConfirmedCompareGenerations(
        streamingCompareMsg.compareGenerations,
        (confirmedGenerationId) =>
          stopGeneration({
            data: { generationId: confirmedGenerationId },
          }),
      )
      const stopped = new Set(stopResult.stoppedGenerationIds)
      setMessages((prev) =>
        prev.map((m) =>
          m.id === streamingCompareMsg.id
            ? {
                ...m,
                streaming: stopResult.hasUnstoppedGeneration,
                sharedSearchState: stopResult.hasUnstoppedGeneration
                  ? m.sharedSearchState
                  : transitionSearchPhase(m.sharedSearchState, 'cancelled'),
                compareGenerations: m.compareGenerations?.map((g) =>
                  g.serverGenerationId && stopped.has(g.serverGenerationId)
                    ? {
                        ...g,
                        status: 'cancelled',
                        activity: finalizeResponseActivity(
                          g.activity,
                          'cancelled',
                        ),
                      }
                    : g,
                ),
              }
            : m,
        ),
      )
      setIsStreaming(stopResult.hasUnstoppedGeneration)
      await refreshMessages().catch(() => {})
      void refreshCredits()
      return
    }

    const activeGenerationId =
      generationId ??
      messages.find((message) => message.streaming)?.generationRunId ??
      null
    if (activeGenerationId) {
      try {
        await stopGeneration({ data: { generationId: activeGenerationId } })
      } catch {}
    }

    setIsStreaming(false)
    setMessages((prev) =>
      prev.map((m) =>
        m.streaming
          ? {
              ...m,
              streaming: false,
              cancelled: true,
              activity: finalizeResponseActivity(m.activity, 'cancelled'),
              searchState: transitionSearchPhase(m.searchState, 'cancelled'),
              sharedSearchState: transitionSearchPhase(
                m.sharedSearchState,
                'cancelled',
              ),
            }
          : m,
      ),
    )
    await refreshMessages().catch(() => {})
    void refreshCredits()
  }

  const handleStopPerModel = async (genId: string) => {
    const generation = messages
      .flatMap((message) => message.compareGenerations ?? [])
      .find(
        (candidate) =>
          candidate.id === genId || candidate.serverGenerationId === genId,
      )
    if (!generation) return
    userStoppedRef.current.add(generation.id)
    if (generation.serverGenerationId) {
      userStoppedRef.current.add(generation.serverGenerationId)
    }
    const stopResult = await stopConfirmedCompareGenerations(
      [generation],
      (confirmedGenerationId) =>
        stopGeneration({ data: { generationId: confirmedGenerationId } }),
    )
    if (stopResult.stoppedGenerationIds.length === 0) return
    const stoppedGenerationId = stopResult.stoppedGenerationIds[0]
    setMessages((prev) =>
      prev.map((m) =>
        m.compareGenerations
          ? {
              ...m,
              compareGenerations: m.compareGenerations.map((g) =>
                g.serverGenerationId === stoppedGenerationId
                  ? {
                      ...g,
                      status: 'cancelled',
                      activity: finalizeResponseActivity(
                        g.activity,
                        'cancelled',
                      ),
                    }
                  : g,
              ),
            }
          : m,
      ),
    )
    await refreshMessages().catch(() => {})
    void refreshCredits()
  }

  const handleRetry = async (genId: string) => {
    if (isStreaming) return
    const isTarget = (candidate: CompareColumn) =>
      candidate.id === genId || candidate.serverGenerationId === genId
    const compareMessage = messages.find((message) =>
      message.compareGenerations?.some(isTarget),
    )
    const column = compareMessage?.compareGenerations?.find(isTarget)
    const single = column
      ? undefined
      : messages.find(
          (message) =>
            message.role === 'assistant' &&
            !message.artifactKind &&
            (message.generationRunId === genId || message.id === genId),
        )
    // A request made in this session is resent with its original options.
    if (single?.onRetry) {
      single.onRetry()
      return
    }
    const retriedRunId = column
      ? (column.serverGenerationId ?? column.id)
      : single?.generationRunId
    if (!retriedRunId) return
    const versionId = crypto.randomUUID()
    const messageId = compareMessage?.id ?? versionId
    let activity: ResponseActivityState = createInitialResponseActivity(
      Date.now(),
    )
    setIsStreaming(true)
    setMessages((prev) => {
      if (!compareMessage || !column) {
        return [
          ...prev,
          {
            id: versionId,
            role: 'assistant',
            content: '',
            modelId: single?.modelId,
            streaming: true,
            liveStream: true,
            activity,
          },
        ]
      }
      const fresh: CompareColumn = {
        id: versionId,
        clientKey: versionId,
        modelId: column.modelId,
        status: 'streaming',
        content: '',
        activity,
      }
      return prev.map((m) => {
        if (m.id !== compareMessage.id || !m.compareGenerations) return m
        const after =
          m.compareGenerations.findLastIndex(
            (g) => g.modelId === column.modelId,
          ) + 1
        return {
          ...m,
          streaming: true,
          liveStream: true,
          compareGenerations: [
            ...m.compareGenerations.slice(0, after),
            fresh,
            ...m.compareGenerations.slice(after),
          ],
        }
      })
    })

    type VersionPatch = Partial<
      Pick<
        CompareColumn,
        | 'content'
        | 'contentParts'
        | 'activity'
        | 'status'
        | 'serverGenerationId'
      >
    > & { error?: StreamFailure }
    const patchVersion = (patch: VersionPatch) =>
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== messageId) return m
          if (compareMessage) {
            return {
              ...m,
              compareGenerations: m.compareGenerations?.map((g) =>
                g.id === versionId ? { ...g, ...patch } : g,
              ),
            }
          }
          const { status, error, serverGenerationId, ...output } = patch
          return {
            ...m,
            ...output,
            ...(serverGenerationId
              ? { generationRunId: serverGenerationId }
              : {}),
            ...(status
              ? { streaming: false, cancelled: status === 'cancelled' }
              : {}),
            ...(error
              ? { errorCode: error.code, errorMessage: error.message }
              : {}),
          }
        }),
      )

    let full = ''
    let retryParts: ResponsePart[] = []
    let retryArtifact: ArtifactDescriptor | null = null
    let streamError: StreamFailure | null = null
    let streamCancelled = false
    let serverGenerationId: string | null = null
    try {
      const response = (await retryGeneration({
        data: { generationId: retriedRunId },
      })) as Response
      if (compareMessage && response.headers.get('X-Artifact-Kind')) {
        const updateRetriedArtifactGeneration = (
          event: Pick<ArtifactStreamEvent, 'generationId' | 'modelId'>,
          update: (generation: CompareColumn) => CompareColumn,
        ) => {
          setMessages((current) =>
            current.map((message) =>
              message.id === compareMessage.id && message.compareGenerations
                ? {
                    ...message,
                    compareGenerations: updateArtifactGenerationFromEvent(
                      message.compareGenerations,
                      event,
                      update,
                      versionId,
                    ),
                  }
                : message,
            ),
          )
        }

        await consumeArtifactEventResponse(
          response,
          (event) =>
            applyCompareArtifactEvent(event, updateRetriedArtifactGeneration),
          async () => {
            void queryClient.invalidateQueries({
              queryKey: ['conversation-artifacts', conversationId],
            })
            refreshConversationList()
          },
        )
        return
      }
      serverGenerationId = response.headers.get('X-Generation-Id')
      if (serverGenerationId) {
        patchVersion({ serverGenerationId })
        setGenerationId(serverGenerationId)
      }
      function applyRetryLine(line: string) {
        const data = parseSseDataLine(line)
        if (data === null) return
        let parsed: Record<string, unknown> | null = null
        try {
          const value: unknown = JSON.parse(data)
          parsed =
            value && typeof value === 'object'
              ? (value as Record<string, unknown>)
              : null
        } catch {
          parsed = null
        }
        const terminal = parsed ? readStreamTerminal(parsed) : null
        if (terminal === 'cancelled') {
          streamCancelled = true
          return
        }
        if (terminal) {
          streamError ??= terminal
          return
        }
        if (parsed?.type === 'reasoning-status') {
          const event = parseReasoningStatusEvent(parsed)
          if (event) {
            activity = applyReasoningStatusEvent(activity, event)
            patchVersion({ activity })
          }
          return
        }
        if (parsed?.type === 'tool-status') {
          const event = parseToolStatusEvent(parsed)
          if (event) {
            activity = applyToolStatusEvent(activity, event)
            patchVersion({ activity })
          }
          return
        }
        if (parsed?.type === 'ui-spec') {
          activity = transitionResponseActivityOnContent(activity)
          const validated = validateGenerativeUiSpec(parsed.spec)
          retryParts = validated.ok
            ? appendUiSpecPart(retryParts, validated.spec)
            : appendFallbackPart(retryParts)
        } else if (parsed?.type === 'ui-fallback') {
          retryParts = appendFallbackPart(retryParts)
        } else if (parsed?.type === 'visual-spec') {
          activity = transitionResponseActivityOnContent(activity)
          const validated = validateVisualizationSpec(parsed.spec)
          retryParts = validated.ok
            ? appendVisualSpecPart(retryParts, validated.spec)
            : appendVisualFallbackPart(retryParts)
        } else if (parsed?.type === 'visual-fallback') {
          retryParts = appendVisualFallbackPart(retryParts)
        } else if (parsed?.type === 'artifact-status') {
          const event = parsed as Extract<
            ArtifactStreamEvent,
            { type: 'artifact-status' }
          >
          setMessages((prev) =>
            prev.map((m) =>
              m.id === messageId
                ? {
                    ...m,
                    artifactKind: event.kind,
                    artifactStatus: event.phase,
                    ...(event.section
                      ? { artifactSection: event.section }
                      : {}),
                    ...(event.phase === 'failed' && event.message
                      ? { errorMessage: event.message }
                      : {}),
                  }
                : m,
            ),
          )
          return
        } else if (parsed?.type === 'artifact-created') {
          const descriptor = mergeCreatedArtifact(
            parsed as Extract<
              ArtifactStreamEvent,
              { type: 'artifact-created' }
            >,
          )
          retryArtifact = descriptor
          setMessages((prev) =>
            prev.map((m) =>
              m.id === messageId
                ? {
                    ...m,
                    artifactKind: descriptor.kind,
                    artifactStatus: 'completed',
                    artifact: descriptor,
                  }
                : m,
            ),
          )
          return
        } else if (parsed?.type === 'artifact-error') {
          const event = parsed as Extract<
            ArtifactStreamEvent,
            { type: 'artifact-error' }
          >
          setMessages((prev) =>
            prev.map((m) =>
              m.id === messageId
                ? {
                    ...m,
                    artifactKind: event.kind,
                    artifactStatus: 'failed',
                    errorMessage:
                      event.message ?? 'Gagal membuat file dokumen.',
                  }
                : m,
            ),
          )
          return
        } else if (parsed) {
          const delta =
            typeof parsed.delta === 'string'
              ? parsed.delta
              : typeof parsed.textDelta === 'string'
                ? parsed.textDelta
                : null
          if (delta === null) return
          activity = transitionResponseActivityOnContent(activity)
          full += delta
          retryParts = appendTextPart(retryParts, delta)
        } else {
          activity = transitionResponseActivityOnContent(activity)
          full += data
          retryParts = appendTextPart(retryParts, data)
        }
        patchVersion({ content: full, contentParts: retryParts, activity })
      }
      const reader = response.body?.getReader()
      if (!reader) {
        full = await response.text()
        retryParts = appendTextPart([], full)
      } else {
        const decoder = new TextDecoder()
        let retryBuffer = ''
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          retryBuffer += decoder.decode(value, { stream: true })
          const lines = retryBuffer.split('\n')
          retryBuffer = lines.pop() ?? ''
          for (const line of lines) applyRetryLine(line)
        }
        retryBuffer += decoder.decode()
        if (retryBuffer.trim()) {
          for (const line of retryBuffer.split('\n')) applyRetryLine(line)
        }
      }
      const hasOutput =
        hasResponseOutput({
          content: full,
          contentParts: retryParts,
        }) || Boolean(retryArtifact)
      const stopped = streamCancelled || userStoppedRef.current.has(versionId)
      const failure = stopped
        ? null
        : ((streamError as StreamFailure | null) ??
          (hasOutput ? null : EMPTY_ANSWER_FAILURE))
      const status = stopped ? 'cancelled' : failure ? 'failed' : 'completed'
      patchVersion({
        content: hasOutput ? full : '',
        contentParts: hasOutput ? retryParts : undefined,
        status,
        activity: finalizeResponseActivity(activity, status),
        ...(failure ? { error: failure } : {}),
      })
    } catch (e) {
      const err = e as Error & { code?: string }
      const status = userStoppedRef.current.has(versionId)
        ? 'cancelled'
        : 'failed'
      const received = hasResponseOutput({
        content: full,
        contentParts: retryParts,
      })
      patchVersion({
        status,
        activity: finalizeResponseActivity(activity, status),
        ...(status === 'failed'
          ? {
              error: {
                message: humanizeGenerationError(err).userMessage,
                code: err.code ?? (received ? 'ERR-007' : 'ERR-001'),
              },
            }
          : {}),
      })
    } finally {
      setIsStreaming(false)
      setGenerationId(null)
      setMessages((current) =>
        current.map((message) =>
          message.id === messageId
            ? { ...message, streaming: false, liveStream: false }
            : message,
        ),
      )
      await refreshMessages().catch(() => {})
      void refreshCredits()
    }
  }

  const handleRetryArtifact = async (failedGenId: string) => {
    if (isStreaming) return
    const failedMsg = messages.find(
      (m) =>
        m.generationRunId === failedGenId ||
        m.artifactGenerations?.some(
          (generation) => generation.id === failedGenId,
        ),
    )
    if (!failedMsg || failedGenId.startsWith('pending:')) return
    const failedGeneration = failedMsg.artifactGenerations?.find(
      (generation) => generation.id === failedGenId,
    )
    const pending: ChatMessageArtifactGeneration = {
      ...failedGeneration,
      id: failedGenId,
      kind: failedGeneration?.kind ?? failedMsg.artifactKind ?? 'prd',
      phase: 'preparing',
      assistantText: '',
      errorMessage: undefined,
      artifact: undefined,
    }
    const updateMessage = (update: (message: ChatMessage) => ChatMessage) =>
      setMessages((previous) =>
        previous.map((message) =>
          message.id === failedMsg.id ? update(message) : message,
        ),
      )
    updateMessage((message) => ({
      ...message,
      streaming: true,
      artifactStatus: undefined,
      artifact: undefined,
      errorMessage: undefined,
      artifactGenerations: failedGeneration
        ? message.artifactGenerations?.map((generation) =>
            generation.id === failedGenId ? pending : generation,
          )
        : [pending],
    }))
    let activeGenId = failedGenId
    const runToken = ++revisionRunTokenRef.current
    const failRetry = (messageText: string) =>
      updateMessage((message) => ({
        ...message,
        streaming: false,
        artifactGenerations: message.artifactGenerations?.map((generation) =>
          generation.id === activeGenId
            ? { ...generation, phase: 'failed', errorMessage: messageText }
            : generation,
        ),
      }))
    setIsStreaming(true)
    setGenerationId(null)
    try {
      const response = (await retryGeneration({
        data: { generationId: failedGenId },
      })) as Response
      const routerModelId = response.headers.get('X-Router-Model-Id')
      activeGenId = response.headers.get('X-Generation-Id') ?? failedGenId
      setGenerationId(activeGenId)
      updateMessage((message) => ({
        ...message,
        ...(routerModelId ? { routerModelId } : {}),
        generationRunId:
          message.generationRunId === failedGenId
            ? activeGenId
            : message.generationRunId,
        artifactGenerations: message.artifactGenerations?.map((generation) =>
          generation.id === failedGenId
            ? { ...generation, id: activeGenId }
            : generation,
        ),
      }))
      const reader = response.body?.getReader()
      if (!reader) {
        clearRevisionOverlay(runToken, activeGenId)
        failRetry('Gagal menjalankan ulang pembuatan.')
        return
      }
      const decoder = new TextDecoder()
      const parser = createArtifactSseParser({
        onEvent: (event) => {
          applyRevisionOverlayEvent(runToken, event, activeGenId)
          if (event.type === 'artifact-created') {
            setPendingDesignClarification(null)
          }
          const descriptor =
            event.type === 'artifact-created'
              ? mergeCreatedArtifact(event)
              : undefined
          updateMessage((message) => ({
            ...applyArtifactEventToMessage(message, event, descriptor),
            ...(event.type === 'artifact-done' ||
            event.type === 'artifact-error'
              ? { streaming: false }
              : {}),
          }))
        },
        onError: () => {
          clearRevisionOverlay(runToken, activeGenId)
          failRetry('Koneksi terputus saat membuat ulang.')
        },
      })
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        parser.push(decoder.decode(value, { stream: true }))
      }
      parser.flush()
      await refreshMessages()
      refreshConversationList()
      void refreshCredits()
    } catch (e) {
      clearRevisionOverlay(runToken, activeGenId)
      const err = e as Error & { status?: number; code?: string }
      if (err.status === 402 || err.code === 'ERR-019') {
        setUpgradeOpen(true)
      }
      failRetry(humanizeGenerationError(err).userMessage)
    } finally {
      clearRevisionOverlay(runToken, activeGenId)
      setIsStreaming(false)
      setGenerationId(null)
    }
  }

  const handleSelectArtifactTab = (artifactId: string) => {
    setArtifactWorkspace((current) => openArtifact(current, { artifactId }))
  }
  const handleArtifactVersionChange = (input: {
    artifactId: string
    versionId: string
  }) => {
    setArtifactWorkspace((current) => selectArtifactVersion(current, input))
  }
  const handleCloseArtifactTab = (artifactId: string) => {
    if (artifactWorkspace.openArtifactIds.length === 1)
      setArtifactPanelExpanded(false)
    setArtifactWorkspace((current) => closeArtifactTab(current, artifactId))
  }
  const handleCloseArtifactPanel = () => {
    setArtifactPanelExpanded(false)
    setArtifactWorkspace((current) => closeArtifactPanel(current))
  }
  const handleRememberArtifactScroll = (input: {
    artifactId: string
    versionId: string
    scrollTop: number
  }) => {
    setArtifactWorkspace((current) => rememberArtifactScroll(current, input))
  }

  const isActiveDesignCanvas =
    artifactWorkspace.isArtifactPanelOpen &&
    activeArtifactSummary?.kind === 'design-canvas'

  const handlePersistDesignLayout = async ({
    artifactId,
    patch,
  }: {
    artifactId: string
    patch: DesignCanvasLayoutPatch
  }): Promise<void> => {
    const layoutState = await saveDesignCanvasLayout({
      data: { artifactId, patch },
    })
    queryClient.setQueryData<ArtifactDetail>(
      ['artifact', artifactId],
      (current) => (current ? { ...current, layoutState } : current),
    )
  }

  const handleSaveDesignSource = async (data: SaveDesignSourceInput) => {
    const detail = await saveDesignSource({ data })
    setPendingDesignClarification((current) =>
      current?.artifactId === data.artifactId ? null : current,
    )
    queryClient.setQueryData(['artifact', data.artifactId], detail)
    queryClient.setQueryData<ArtifactSummary[]>(
      ['conversation-artifacts', conversationId],
      (current) =>
        (current ?? []).map((item) =>
          item.artifactId === detail.artifactId ? detail : item,
        ),
    )
    setArtifactWorkspace((current) =>
      current.activeArtifactId === data.artifactId
        ? selectArtifactVersion(current, {
            artifactId: detail.artifactId,
            versionId: detail.currentVersionId,
          })
        : current,
    )
  }
  const activeDesignContext =
    isActiveDesignCanvas &&
    designContext?.artifactId === activeArtifactSummary?.artifactId &&
    designContext.versionId === activeArtifactSummary?.currentVersionId
      ? designContext
      : null

  return (
    <WorkspaceShell
      credits={credits}
      planId={activePlanId}
      entitlement={activeEntitlement}
      activeConversationId={conversationId}
      onNewChat={() => {
        void navigate({ to: '/' })
      }}
      onSelectConversation={(id) => {
        void navigate({
          to: '/chat/$conversationId',
          params: { conversationId: id },
        })
      }}
    >
      <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {webSearchToast && (
          <div
            role="status"
            data-testid="web-search-toast"
            className="absolute right-3 top-14 z-30 max-w-[calc(100%-1.5rem)] rounded-md border border-hairline bg-pure-white px-4 py-3 text-[13px] text-ink shadow-sm"
          >
            Web search tidak tersedia. Melanjutkan tanpa hasil web.
          </div>
        )}
        <ConversationArtifactLayout
          canvasOpen={artifactWorkspace.isArtifactPanelOpen}
          canvasExpanded={artifactPanelExpanded}
          preferredWidth={isActiveDesignCanvas ? 760 : undefined}
          chatPane={
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <header
                className={`workspace-header flex shrink-0 items-center justify-end transition-[padding] duration-200 pl-14 lg:pl-6 ${
                  hasUsedCompareMode
                    ? 'pr-4 sm:pr-6 lg:pr-10 xl:pr-12'
                    : 'pr-4 lg:pr-6'
                }`}
              >
                <GlobalNav
                  user={user}
                  authState="authenticated"
                  mode="app"
                  className="flex min-w-0 items-center gap-2 sm:gap-3"
                />
              </header>

              <div className="chat-composer-viewport grid min-h-0 min-w-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)_auto] pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <div
                  ref={scrollRef}
                  data-testid="chat-messages-scroll-area"
                  className="zona-scroll col-start-1 row-start-1 row-span-2 flex min-h-0 min-w-0 flex-col overflow-x-hidden overflow-y-auto"
                >
                  {messageViewState === 'loading' ? (
                    <ConversationLoading />
                  ) : messageViewState === 'error' && messages.length === 0 ? (
                    <ConversationLoadError
                      onRetry={() => void messagesQuery.refetch()}
                    />
                  ) : (
                    <MessageList
                      messages={messages}
                      onRetryGeneration={isStreaming ? undefined : handleRetry}
                      onRateResponse={handleRateResponse}
                      responseRatingPendingIds={responseRatingPendingIds}
                      onStopGeneration={handleStopPerModel}
                      onRetryArtifact={handleRetryArtifact}
                      onOpenArtifact={handleOpenArtifact}
                      onOpenArtifacts={handleOpenArtifacts}
                      scrollRef={scrollRef}
                      hasUsedCompareMode={hasUsedCompareMode}
                    />
                  )}
                </div>

                <div
                  ref={composerContainerRef}
                  data-testid="chat-composer-container"
                  data-analytics-consent-anchor=""
                  className={`pointer-events-none relative z-20 col-start-1 row-start-2 pt-2 transition-[padding] duration-200 ${
                    hasUsedCompareMode
                      ? COMPARE_GUTTER_CLASS
                      : 'px-2 sm:px-4 lg:px-6'
                  }`}
                >
                  <div
                    className={`pointer-events-auto mx-auto w-full transition-[max-width] duration-200 ${
                      hasUsedCompareMode
                        ? COMPARE_MAX_WIDTH_CLASS
                        : 'max-w-[860px]'
                    }`}
                  >
                    {responseRatingNotice && (
                      <p
                        role="status"
                        data-testid="response-rating-notice"
                        className="mb-2 text-center text-[12px] text-stone"
                      >
                        {responseRatingNotice}
                      </p>
                    )}
                    {showLimitNotice && (
                      <ConversationLimitNotice
                        state={conversationLimit}
                        onNewChat={() => {
                          void navigate({ to: '/' })
                        }}
                        onViewPlans={() => {
                          trackAnalyticsEvent('upgrade_clicked')
                          void navigate({ to: '/pricing' })
                        }}
                      />
                    )}
                    <Composer
                      onSend={handleSend}
                      onSendCompare={handleSendCompare}
                      onStop={handleStop}
                      isStreaming={isStreaming}
                      disabled={
                        navigationPending ||
                        messageViewState === 'loading' ||
                        messageViewState === 'error' ||
                        limitReached
                      }
                      credits={credits}
                      planId={activePlanId}
                      value={composerDraft}
                      onChange={setComposerDraft}
                      modelValue={modelId}
                      onModelChange={handleModelChange}
                      skillValue={skillId}
                      onSkillChange={setSkillId}
                      compareEnabled={compareEnabled}
                      onCompareEnabledChange={setCompareEnabled}
                      compareModelIds={compareModelIds}
                      onCompareModelIdsChange={setCompareModelIds}
                      conversationId={conversationId}
                      promptHistory={promptHistory}
                      placement="inline"
                      availableArtifacts={artifactSummaries}
                      designContext={activeDesignContext}
                      onRemoveDesignContext={() => setDesignContext(null)}
                      designDraftPending={designDraftPending}
                      mentionsValue={composerMentions}
                      onMentionsChange={setComposerMentions}
                    />
                  </div>
                </div>
              </div>
            </div>
          }
          canvasPane={
            <ArtifactCanvas
              summaries={artifactSummaries}
              detailsByArtifactId={artifactDetailsById}
              detailSettledByArtifactId={artifactDetailSettledById}
              workspace={artifactWorkspace}
              onSelectTab={handleSelectArtifactTab}
              onVersionChange={handleArtifactVersionChange}
              onCloseTab={handleCloseArtifactTab}
              onClosePanel={handleCloseArtifactPanel}
              expanded={artifactPanelExpanded}
              onToggleExpanded={() =>
                setArtifactPanelExpanded((current) => !current)
              }
              onBackToChat={handleCloseArtifactPanel}
              onCopy={() => undefined}
              onRememberScroll={handleRememberArtifactScroll}
              onAddMention={handleAddMentionFromCanvas}
              onPersistDesignLayout={handlePersistDesignLayout}
              onDesignContextChange={setDesignContext}
              onDesignDirtyChange={setDesignDraftPending}
              onSaveDesignSource={handleSaveDesignSource}
              designBusy={isStreaming}
              processingFrameIds={
                editingFrames?.artifactId === activeArtifactSummary?.artifactId
                  ? editingFrames?.ids
                  : undefined
              }
            />
          }
        />
      </div>
      <InsufficientCreditsDialog
        open={upgradeOpen}
        onOpenChange={setUpgradeOpen}
        onViewPlans={() => {
          trackAnalyticsEvent('upgrade_clicked')
          setUpgradeOpen(false)
          void navigate({ to: '/pricing' })
        }}
      />
    </WorkspaceShell>
  )
}
