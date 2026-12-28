import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  createFileRoute,
  notFound,
  redirect,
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
import { Composer } from '@/components/chat/Composer'
import { ConversationLimitNotice } from '@/components/chat/ConversationLimitNotice'
import {
  ConversationLoadError,
  ConversationLoading,
} from '@/components/chat/ConversationMessageStates'
import { InsufficientCreditsDialog } from '@/components/chat/InsufficientCreditsDialog'
import { type ChatMessage, MessageList } from '@/components/chat/MessageList'
import { GlobalNav } from '@/components/layout/GlobalNav'
import { WorkspaceShell } from '@/components/layout/WorkspaceShell'
import {
  type ArtifactStreamEvent,
  createArtifactSseParser,
} from '@/lib/ai/artifact-stream'
import { parseStreamEvent } from '@/lib/ai/multiplex'
import { parseSseDataLine } from '@/lib/ai/sse-hardening'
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
import { artifactDescriptorSchema } from '@/lib/artifacts/contracts'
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
import { getDefaultSkillPreference } from '@/lib/chat/skill-preference'
import { artifactKindForSkill, buildArtifactAck } from '@/lib/chat/skills'
import type { ResponsePart } from '@/lib/generative-ui/parts'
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
    const scrollContainer = scrollRef.current
    const composerContainer = composerContainerRef.current
    if (
      !scrollContainer ||
      !composerContainer ||
      typeof ResizeObserver === 'undefined'
    ) {
      return
    }

    const updateScrollClearance = () => {
      const clearance = Math.ceil(
        composerContainer.getBoundingClientRect().height + 8,
      )
      scrollContainer.style.setProperty(
        '--chat-composer-clearance',
        `${clearance}px`,
      )
    }

    updateScrollClearance()
    const observer = new ResizeObserver(updateScrollClearance)
    observer.observe(composerContainer)

    return () => {
      observer.disconnect()
      scrollContainer.style.removeProperty('--chat-composer-clearance')
    }
  }, [])
  const activeConversationRef = useRef(conversationId)
  const forceMessageRefreshRef = useRef(false)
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
  const markPromptAccepted = (messageId: string) => {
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
  for (
    let index = 0;
    index < artifactWorkspace.openArtifactIds.length;
    index++
  ) {
    const artifactId = artifactWorkspace.openArtifactIds[index]
    const detail = artifactDetailQueries[index]?.data
    if (detail) artifactDetailsById[artifactId] = detail
  }
  const artifactSummaries = artifactSummariesQuery.data ?? []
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
  }, [conversationId])

  const messageViewState = getConversationViewState({
    messageCount: messages.length,
    isPending: messagesQuery.isPending,
    isError: messagesQuery.isError,
  })

  const handleOpenArtifact = (
    artifact: ArtifactDescriptor | { artifactId: string; versionId: string },
  ) => {
    setArtifactWorkspace((current) =>
      openArtifact(current, {
        artifactId: artifact.artifactId,
        versionId: artifact.versionId,
      }),
    )
  }

  const handleOpenArtifacts = (artifacts: ArtifactDescriptor[]) => {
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
          ? 'PRD'
          : summary.kind === 'agent-skill'
            ? 'Agent Skill'
            : 'Checklist',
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
    })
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
        }
        return previous
          ? current.map((item) =>
              item.artifactId === descriptor.artifactId ? summary : item,
            )
          : [summary, ...current]
      },
    )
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
      updateGeneration(event, (generation) =>
        event.phase === 'failed' || event.phase === 'cancelled'
          ? {
              ...generation,
              status: event.phase,
              error:
                event.phase === 'failed'
                  ? { message: event.message, code: 'ERR-016' }
                  : undefined,
            }
          : generation,
      )
    } else if (event.type === 'artifact-created') {
      const descriptor = mergeCreatedArtifact(event)
      updateGeneration(event, (generation) => ({
        ...generation,
        content: event.summary,
        artifact: descriptor,
      }))
    } else if (event.type === 'artifact-error') {
      updateGeneration(event, (generation) => ({
        ...generation,
        status: 'failed',
        error: { message: event.message ?? event.code, code: event.code },
      }))
    } else if (event.type === 'artifact-done') {
      updateGeneration(event, (generation) => ({
        ...generation,
        status: event.status,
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
  const handleModelChange = (id: string) => {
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
    const ack = buildArtifactAck(kind, content)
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
      artifactAck: ack,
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
          if (event.type === 'artifact-status') {
            if (event.phase === 'failed') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        artifactStatus: 'failed',
                        errorMessage: event.message,
                        streaming: false,
                      }
                    : m,
                ),
              )
            } else if (event.phase === 'cancelled') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        artifactStatus: 'cancelled' as const,
                        streaming: false,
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
                        artifactStatus: event.phase,
                        ...(event.phase === 'generating' && event.section
                          ? { artifactSection: event.section }
                          : {}),
                      }
                    : m,
                ),
              )
            }
          } else if (event.type === 'artifact-created') {
            const descriptor = mergeCreatedArtifact(event)
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      artifactKind: event.kind,
                      artifact: descriptor,
                      content: event.summary,
                    }
                  : m,
              ),
            )
          } else if (event.type === 'artifact-error') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      artifactStatus: 'failed',
                      errorMessage: event.message ?? event.code,
                      streaming: false,
                    }
                  : m,
              ),
            )
          } else if (event.type === 'artifact-done') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      artifactStatus:
                        event.status === 'failed' ? 'failed' : event.status,
                      streaming: false,
                    }
                  : m,
              ),
            )
          }
        },
        onError: () => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, artifactStatus: 'failed' as const, streaming: false }
                : m,
            ),
          )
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
    const assistantIds = targets.map(() => crypto.randomUUID())
    const assistantMsgs: ChatMessage[] = targets.map((target, idx) => {
      const summary = artifactSummaries.find(
        (s) => s.artifactId === target.artifactId,
      )
      const kind = summary?.kind ?? 'prd'
      return {
        id: assistantIds[idx],
        role: 'assistant',
        content: '',
        modelId,
        streaming: true,
        artifactStatus: 'preparing',
        artifactKind: kind,
        artifactAck: buildArtifactAck(kind, content),
      }
    })
    setMessages((prev) => [...prev, userMsg, ...assistantMsgs])
    setIsStreaming(true)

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
      if (genId) setGenerationId(genId)

      refreshConversationList()
      setTimeout(refreshConversationList, 3000)

      const reader = response.body?.getReader()
      if (!reader) throw new Error('Response stream not readable')

      const decoder = new TextDecoder()
      const parser = createArtifactSseParser({
        onEvent: (event) => {
          if (event.type === 'artifact-created') {
            const descriptor = mergeCreatedArtifact(event)
            setMessages((prev) =>
              prev.map((msg) => {
                if (msg.role !== 'assistant') return msg
                if (
                  (msg.generationRunId &&
                    msg.generationRunId === event.generationId) ||
                  (!msg.generationRunId && msg.artifactKind === event.kind)
                ) {
                  return {
                    ...msg,
                    generationRunId: event.generationId,
                    artifact: descriptor,
                    artifactStatus: 'completed' as const,
                    content: event.summary,
                    streaming: false,
                  }
                }
                return msg
              }),
            )
          } else if (event.type === 'artifact-status') {
            setMessages((prev) =>
              prev.map((msg) => {
                if (
                  msg.role === 'assistant' &&
                  (event.generationId === msg.generationRunId ||
                    (!msg.generationRunId && msg.artifactKind === event.kind))
                ) {
                  return {
                    ...msg,
                    generationRunId: event.generationId,
                    artifactStatus: event.phase,
                    artifactSection: event.section,
                  }
                }
                return msg
              }),
            )
          } else if (event.type === 'artifact-error') {
            setMessages((prev) =>
              prev.map((msg) => {
                if (
                  msg.role === 'assistant' &&
                  (event.generationId === msg.generationRunId ||
                    (!msg.generationRunId && msg.artifactKind === event.kind))
                ) {
                  return {
                    ...msg,
                    generationRunId: event.generationId,
                    artifactStatus: 'failed' as const,
                    errorMessage: event.message ?? 'Revisi artifact gagal.',
                    streaming: false,
                  }
                }
                return msg
              }),
            )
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

      await refreshMessages()
      refreshConversationList()
      void refreshCredits()
    } catch (e) {
      if (isConversationLimitError(e)) {
        handleConversationLimitRejection({
          content,
          optimisticIds: [userMsg.id, ...assistantIds],
        })
        return
      }
      const err = e as Error & { status?: number; code?: string }
      if (err.status === 402 || err.code === 'ERR-019') {
        setUpgradeOpen(true)
      }
      setMessages((prev) =>
        prev.map((m) =>
          (assistantIds as readonly string[]).includes(m.id)
            ? {
                ...m,
                artifactStatus: 'failed',
                errorMessage: humanizeGenerationError(err).userMessage,
                streaming: false,
              }
            : m,
        ),
      )
    } finally {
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
    const initialGens = modelIds.map((mid) => ({
      id: crypto.randomUUID(),
      modelId: mid,
      status: 'streaming',
      content: '',
    }))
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
      markPromptAccepted(userMsg.id)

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
      return handleSendArtifact(
        content,
        modelId,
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
      activity: activityState,
    }
    setMessages((prev) => [...prev, userMsg, assistantMsg])
    setIsStreaming(true)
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
      let sseBuffer = ''
      let streamError: { message: string; code: string } | null = null
      let searchState: WebSearchActivityState | undefined
      let sawSearchStatus = false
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
          if (parsed.type === 'generation-error') {
            streamError = {
              message:
                typeof parsed.error === 'string'
                  ? parsed.error
                  : 'Model gagal merespons.',
              code: typeof parsed.code === 'string' ? parsed.code : 'ERR-001',
            }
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
      const hasFinalText =
        Boolean(fullText && fullText.trim().length > 0) ||
        streamParts.some((part) => part.kind !== 'text')
      const terminalError = streamError as {
        message: string
        code: string
      } | null
      const finalizedActivity = finalizeResponseActivity(
        activityState,
        hasFinalText && !terminalError ? 'completed' : 'failed',
      )
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? hasFinalText
              ? {
                  ...m,
                  content: fullText,
                  contentParts: streamParts,
                  streaming: false,
                  activity: finalizedActivity,
                  ...(finalizedSearchState
                    ? { searchState: finalizedSearchState }
                    : {}),
                  ...(terminalError
                    ? {
                        errorCode: terminalError.code,
                        errorMessage: terminalError.message,
                      }
                    : {}),
                }
              : {
                  ...m,
                  content: '',
                  contentParts: undefined,
                  streaming: false,
                  activity: finalizedActivity,
                  ...(finalizedSearchState
                    ? { searchState: finalizedSearchState }
                    : {}),
                  errorCode: terminalError?.code ?? 'ERR-001',
                  errorMessage:
                    terminalError?.message ??
                    'Model tidak menghasilkan jawaban akhir. Coba lagi.',
                  onRetry: () =>
                    void handleSend(
                      content,
                      modelId,
                      skillId,
                      attachmentIds,
                      enableWebSearch,
                    ),
                }
            : m,
        ),
      )
      // A stream that ended without content has already set a local terminal
      // error. Refreshing here would overwrite it with an empty hydrated card
      // when the run is still streaming or was cancelled server-side.
      if (hasFinalText) {
        await refreshMessages()
      }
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
                  activity: finalizeResponseActivity(m.activity, 'failed'),
                }
              : m,
          ),
        )
      } else {
        const premiumLocked = err.code === 'ERR-022'
        const userMessage = premiumLocked
          ? 'Model ini hanya tersedia untuk paket Pro atau Ultra. Buka halaman harga untuk upgrade.'
          : humanizeGenerationError(err).userMessage
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: '',
                  errorCode: err.code,
                  errorMessage: userMessage,
                  streaming: false,
                  activity: finalizeResponseActivity(m.activity, 'failed'),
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
      compareGenerations: modelIds.map((selectedModelId) => ({
        id: crypto.randomUUID(),
        modelId: selectedModelId,
        status: 'streaming',
        content: '',
      })),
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
      markPromptAccepted(userMsg.id)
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
    const initialGens = modelIds.map((mid) => ({
      id: crypto.randomUUID(),
      modelId: mid,
      status: 'streaming',
      content: '',
      activity: createInitialResponseActivity(compareStartedAt),
    }))
    const compareMsg: ChatMessage = {
      id: compareAssistantId,
      role: 'assistant',
      content: '',
      streaming: true,
      compareGenerations: initialGens,
    }
    setMessages((prev) => [...prev, userMsg, compareMsg])
    setIsStreaming(true)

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
      markPromptAccepted(userMsg.id)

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
            m.id === compareAssistantId ? { ...m, streaming: false } : m,
          ),
        )
        setIsStreaming(false)
        return
      }

      const decoder = new TextDecoder()
      let buffer = ''
      let sharedSearchState: WebSearchActivityState | undefined
      let sawCompareSearchStatus = false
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
              const modelIdx = modelIds.indexOf(event.modelId)
              if (modelIdx !== -1) {
                genIdToIndex.set(event.generationId, modelIdx)
                updateCompareGen((gens) =>
                  gens.map((g, i) =>
                    i === modelIdx
                      ? {
                          ...g,
                          id: event.generationId,
                          serverGenerationId: event.generationId,
                          activity: modelActivities[modelIdx],
                        }
                      : g,
                  ),
                )
              }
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
                    const hasValidAnswer =
                      Boolean(g.content && g.content.trim().length > 0) ||
                      (g.contentParts ?? []).some(
                        (part) => part.kind !== 'text',
                      )
                    const nextActivity = finalizeResponseActivity(
                      modelActivities[idx],
                      hasValidAnswer ? 'completed' : 'failed',
                    )
                    if (nextActivity) modelActivities[idx] = nextActivity
                    if (!hasValidAnswer) {
                      return {
                        ...g,
                        status: 'failed',
                        activity: nextActivity,
                        error: {
                          message:
                            'Model tidak menghasilkan jawaban akhir. Coba lagi.',
                          code: 'ERR-001',
                        },
                      }
                    }
                    return { ...g, status: 'completed', activity: nextActivity }
                  }),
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

      // Guard: all compare generations must have valid final content or be marked failed
      updateCompareGen((gens) =>
        gens.map((g, i) => {
          if (g.status === 'failed') {
            return {
              ...g,
              activity: finalizeResponseActivity(
                modelActivities[i] ?? g.activity,
                'failed',
              ),
            }
          }
          const hasValidAnswer =
            Boolean(g.content && g.content.trim().length > 0) ||
            (g.contentParts ?? []).some((part) => part.kind !== 'text')
          const nextActivity = finalizeResponseActivity(
            modelActivities[i] ?? g.activity,
            hasValidAnswer ? 'completed' : 'failed',
          )
          if (!hasValidAnswer) {
            return {
              ...g,
              status: 'failed',
              activity: nextActivity,
              error: {
                message: 'Model tidak menghasilkan jawaban akhir. Coba lagi.',
                code: 'ERR-001',
              },
            }
          }
          return { ...g, status: 'completed', activity: nextActivity }
        }),
      )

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
                ...(finalizedSharedSearch
                  ? { sharedSearchState: finalizedSharedSearch }
                  : {}),
                compareGenerations: m.compareGenerations?.map((g, i) => {
                  if (g.status === 'failed') return g
                  const hasValidAnswer =
                    Boolean(g.content && g.content.trim().length > 0) ||
                    (g.contentParts ?? []).some((part) => part.kind !== 'text')
                  const nextActivity = finalizeResponseActivity(
                    modelActivities[i] ?? g.activity,
                    hasValidAnswer ? 'completed' : 'failed',
                  )
                  return hasValidAnswer
                    ? { ...g, status: 'completed', activity: nextActivity }
                    : {
                        ...g,
                        status: 'failed',
                        activity: nextActivity,
                        error: {
                          message:
                            'Model tidak menghasilkan jawaban akhir. Coba lagi.',
                          code: 'ERR-001',
                        },
                      }
                }),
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
                compareGenerations: m.compareGenerations?.map((g) =>
                  g.status === 'streaming'
                    ? {
                        ...g,
                        status: 'failed',
                        activity: finalizeResponseActivity(
                          g.activity,
                          'failed',
                        ),
                        content: errorContent,
                        error: {
                          message: errorContent,
                          code: err.code ?? 'ERR-001',
                        },
                      }
                    : g,
                ),
              }
            : m,
        ),
      )
    } finally {
      setIsStreaming(false)
    }
  }

  const sendPendingMessage = useEffectEvent((pending: PendingMessage) => {
    setModelId(pending.modelId)
    setSkillId(pending.skillId)
    if (pending.modelIds && pending.modelIds.length >= 2) {
      setMode('compare')
      setCompareModelIds(pending.modelIds)
      void handleSendCompare(
        pending.content,
        pending.modelIds,
        pending.skillId,
        pending.attachmentIds,
        pending.enableWebSearch,
        pending.artifactMentions as ArtifactMentionInput[] | undefined,
      )
      return
    }
    void handleSend(
      pending.content,
      pending.modelId,
      pending.skillId,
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
  }

  const handleStopPerModel = async (genId: string) => {
    const generation = messages
      .flatMap((message) => message.compareGenerations ?? [])
      .find(
        (candidate) =>
          candidate.id === genId || candidate.serverGenerationId === genId,
      )
    if (!generation) return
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
  }

  const handleRetry = async (genId: string) => {
    const retryMessage = messages.find((message) =>
      message.compareGenerations?.some(
        (generation) =>
          generation.id === genId || generation.serverGenerationId === genId,
      ),
    )
    const targetGeneration = retryMessage?.compareGenerations?.find(
      (generation) =>
        generation.id === genId || generation.serverGenerationId === genId,
    )
    if (!retryMessage || !targetGeneration) return
    let retryActivityState: ResponseActivityState =
      createInitialResponseActivity(Date.now())
    setIsStreaming(true)
    setMessages((prev) =>
      prev.map((m) =>
        m.id === retryMessage.id && m.compareGenerations
          ? {
              ...m,
              streaming: true,
              compareGenerations: m.compareGenerations.map((g) =>
                g.id === targetGeneration.id
                  ? {
                      ...g,
                      status: 'streaming',
                      activity: retryActivityState,
                      content: '',
                      contentParts: undefined,
                      error: undefined,
                      artifact: undefined,
                      serverGenerationId: undefined,
                    }
                  : g,
              ),
            }
          : m,
      ),
    )
    try {
      const response = (await retryGeneration({
        data: { generationId: genId },
      })) as Response
      if (response.headers.get('X-Artifact-Kind')) {
        const updateRetriedArtifactGeneration = (
          event: Pick<ArtifactStreamEvent, 'generationId' | 'modelId'>,
          update: (
            generation: NonNullable<ChatMessage['compareGenerations']>[number],
          ) => NonNullable<ChatMessage['compareGenerations']>[number],
        ) => {
          setMessages((current) =>
            current.map((message) =>
              message.id === retryMessage.id && message.compareGenerations
                ? {
                    ...message,
                    compareGenerations: updateArtifactGenerationFromEvent(
                      message.compareGenerations,
                      event,
                      update,
                      genId,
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
            await refreshMessages()
            void queryClient.invalidateQueries({
              queryKey: ['conversation-artifacts', conversationId],
            })
            refreshConversationList()
            void refreshCredits()
          },
        )
        return
      }
      const reader = response.body?.getReader()
      if (!reader) {
        const text = await response.text()
        const finishedRetryActivity = finalizeResponseActivity(
          retryActivityState,
          text.trim().length > 0 ? 'completed' : 'failed',
        )
        setMessages((prev) =>
          prev.map((m) =>
            m.compareGenerations
              ? {
                  ...m,
                  compareGenerations: m.compareGenerations.map((g) =>
                    g.id === genId
                      ? {
                          ...g,
                          content: text,
                          status: 'completed',
                          activity: finishedRetryActivity,
                        }
                      : g,
                  ),
                }
              : m,
          ),
        )
        await refreshMessages().catch(() => {})
        return
      }
      const decoder = new TextDecoder()
      let full = ''
      let retryParts: ResponsePart[] = []
      let retryBuffer = ''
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
        if (parsed?.type === 'reasoning-status') {
          const event = parseReasoningStatusEvent(parsed)
          if (event) {
            retryActivityState = applyReasoningStatusEvent(
              retryActivityState,
              event,
            )
            const nextActivity = retryActivityState
            setMessages((prev) =>
              prev.map((m) =>
                m.compareGenerations
                  ? {
                      ...m,
                      compareGenerations: m.compareGenerations.map((g) =>
                        g.id === genId ? { ...g, activity: nextActivity } : g,
                      ),
                    }
                  : m,
              ),
            )
          }
          return
        }
        if (parsed?.type === 'tool-status') {
          const event = parseToolStatusEvent(parsed)
          if (event) {
            retryActivityState = applyToolStatusEvent(retryActivityState, event)
            const nextActivity = retryActivityState
            setMessages((prev) =>
              prev.map((m) =>
                m.compareGenerations
                  ? {
                      ...m,
                      compareGenerations: m.compareGenerations.map((g) =>
                        g.id === genId ? { ...g, activity: nextActivity } : g,
                      ),
                    }
                  : m,
              ),
            )
          }
          return
        }
        if (parsed?.type === 'generation-error') {
          retryActivityState =
            finalizeResponseActivity(retryActivityState, 'failed') ??
            retryActivityState
          return
        }
        if (parsed?.type === 'ui-spec') {
          retryActivityState =
            transitionResponseActivityOnContent(retryActivityState)
          const validated = validateGenerativeUiSpec(parsed.spec)
          retryParts = validated.ok
            ? appendUiSpecPart(retryParts, validated.spec)
            : appendFallbackPart(retryParts)
        } else if (parsed?.type === 'ui-fallback') {
          retryParts = appendFallbackPart(retryParts)
        } else if (parsed?.type === 'visual-spec') {
          retryActivityState =
            transitionResponseActivityOnContent(retryActivityState)
          const validated = validateVisualizationSpec(parsed.spec)
          retryParts = validated.ok
            ? appendVisualSpecPart(retryParts, validated.spec)
            : appendVisualFallbackPart(retryParts)
        } else if (parsed?.type === 'visual-fallback') {
          retryParts = appendVisualFallbackPart(retryParts)
        } else if (parsed) {
          const delta =
            typeof parsed.delta === 'string'
              ? parsed.delta
              : typeof parsed.textDelta === 'string'
                ? parsed.textDelta
                : null
          if (delta === null) return
          retryActivityState =
            transitionResponseActivityOnContent(retryActivityState)
          full += delta
          retryParts = appendTextPart(retryParts, delta)
        } else {
          retryActivityState =
            transitionResponseActivityOnContent(retryActivityState)
          full += data
          retryParts = appendTextPart(retryParts, data)
        }
        const nextActivity = retryActivityState
        setMessages((prev) =>
          prev.map((m) =>
            m.compareGenerations
              ? {
                  ...m,
                  compareGenerations: m.compareGenerations.map((g) =>
                    g.id === genId
                      ? {
                          ...g,
                          content: full,
                          contentParts: retryParts,
                          activity: nextActivity,
                        }
                      : g,
                  ),
                }
              : m,
          ),
        )
      }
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
      const hasRetryContent =
        Boolean(full && full.trim().length > 0) ||
        retryParts.some((part) => part.kind !== 'text')
      const finalizedRetryActivity = finalizeResponseActivity(
        retryActivityState,
        hasRetryContent ? 'completed' : 'failed',
      )
      setMessages((prev) =>
        prev.map((m) =>
          m.compareGenerations
            ? {
                ...m,
                compareGenerations: m.compareGenerations.map((g) =>
                  g.id === genId
                    ? hasRetryContent
                      ? {
                          ...g,
                          content: full,
                          contentParts: retryParts,
                          status: 'completed',
                          activity: finalizedRetryActivity,
                          error: undefined,
                        }
                      : {
                          ...g,
                          content: '',
                          contentParts: undefined,
                          status: 'failed',
                          activity: finalizedRetryActivity,
                          error: {
                            message:
                              'Model tidak menghasilkan jawaban akhir. Coba lagi.',
                            code: 'ERR-001',
                          },
                        }
                    : g,
                ),
              }
            : m,
        ),
      )
      await refreshMessages().catch(() => {})
    } catch (e) {
      const err = e as Error
      const msg = humanizeGenerationError(err).userMessage
      setMessages((prev) =>
        prev.map((m) =>
          m.compareGenerations
            ? {
                ...m,
                compareGenerations: m.compareGenerations.map((g) =>
                  g.id === genId
                    ? {
                        ...g,
                        status: 'failed',
                        activity: finalizeResponseActivity(
                          g.activity,
                          'failed',
                        ),
                        error: { message: msg, code: 'ERR-001' },
                        content: '',
                        contentParts: undefined,
                      }
                    : g,
                ),
              }
            : m,
        ),
      )
    } finally {
      setIsStreaming(false)
      setMessages((current) =>
        current.map((message) =>
          message.id === retryMessage.id
            ? { ...message, streaming: false }
            : message,
        ),
      )
    }
  }

  const handleRetryArtifact = async (failedGenId: string) => {
    if (isStreaming) return
    const retryAckId = crypto.randomUUID()
    const failedMsg = messages.find((m) => m.generationRunId === failedGenId)
    const kind = failedMsg?.artifactKind ?? 'prd'
    setMessages((prev) => [
      ...prev,
      {
        id: retryAckId,
        role: 'assistant',
        content: '',
        modelId: failedMsg?.modelId,
        streaming: true,
        artifactStatus: 'preparing',
        artifactKind: kind,
        generationRunId: failedGenId,
        artifactAck: 'Baik, saya coba buat ulang.',
      } satisfies ChatMessage,
    ])
    setIsStreaming(true)
    setGenerationId(failedGenId)
    try {
      const response = (await retryGeneration({
        data: { generationId: failedGenId },
      })) as Response
      const routerModelId = response.headers.get('X-Router-Model-Id')
      if (routerModelId) {
        setMessages((prev) =>
          prev.map((m) => (m.id === retryAckId ? { ...m, routerModelId } : m)),
        )
      }
      const reader = response.body?.getReader()
      if (!reader) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === retryAckId
              ? {
                  ...m,
                  artifactStatus: 'failed',
                  errorMessage: 'Gagal menjalankan ulang pembuatan.',
                  streaming: false,
                }
              : m,
          ),
        )
        return
      }
      const decoder = new TextDecoder()
      const parser = createArtifactSseParser({
        onEvent: (event) => {
          if (event.type === 'artifact-status') {
            if (event.phase === 'failed' || event.phase === 'cancelled') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === retryAckId
                    ? {
                        ...m,
                        artifactStatus:
                          event.phase === 'failed' ? 'failed' : 'cancelled',
                        errorMessage: event.message,
                        streaming: false,
                      }
                    : m,
                ),
              )
            } else {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === retryAckId
                    ? { ...m, artifactStatus: event.phase }
                    : m,
                ),
              )
            }
          } else if (event.type === 'artifact-created') {
            const descriptor = mergeCreatedArtifact(event)
            setMessages((prev) =>
              prev.map((m) =>
                m.id === retryAckId
                  ? {
                      ...m,
                      artifactKind: event.kind,
                      artifact: descriptor,
                      content: event.summary,
                    }
                  : m,
              ),
            )
          } else if (event.type === 'artifact-error') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === retryAckId
                  ? {
                      ...m,
                      artifactStatus: 'failed',
                      errorMessage: event.message ?? event.code,
                      streaming: false,
                    }
                  : m,
              ),
            )
          } else if (event.type === 'artifact-done') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === retryAckId
                  ? {
                      ...m,
                      artifactStatus:
                        event.status === 'failed' ? 'failed' : event.status,
                      streaming: false,
                    }
                  : m,
              ),
            )
          }
        },
        onError: () => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === retryAckId
                ? {
                    ...m,
                    artifactStatus: 'failed' as const,
                    errorMessage: 'Koneksi terputus saat membuat ulang.',
                    streaming: false,
                  }
                : m,
            ),
          )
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
      const err = e as Error & { status?: number; code?: string }
      if (err.status === 402 || err.code === 'ERR-019') {
        setUpgradeOpen(true)
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === retryAckId
            ? {
                ...m,
                artifactStatus: 'failed',
                errorMessage: humanizeGenerationError(err).userMessage,
                streaming: false,
              }
            : m,
        ),
      )
    } finally {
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
    setArtifactWorkspace((current) => closeArtifactTab(current, artifactId))
  }
  const handleCloseArtifactPanel = () => {
    setArtifactWorkspace((current) => closeArtifactPanel(current))
  }
  const handleRememberArtifactScroll = (input: {
    artifactId: string
    versionId: string
    scrollTop: number
  }) => {
    setArtifactWorkspace((current) => rememberArtifactScroll(current, input))
  }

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
            className="fixed right-6 top-6 z-50 rounded-md border border-hairline bg-pure-white px-4 py-3 text-[13px] text-ink shadow-sm"
          >
            Web search tidak tersedia. Melanjutkan tanpa hasil web.
          </div>
        )}
        <ConversationArtifactLayout
          canvasOpen={artifactWorkspace.isArtifactPanelOpen}
          chatPane={
            <>
              <div
                ref={scrollRef}
                data-testid="chat-messages-scroll-area"
                className="zona-scroll flex h-full min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto"
              >
                <header
                  className={`sticky top-0 z-10 flex h-12 shrink-0 items-center justify-end bg-pure-white transition-[padding] duration-200 pl-14 lg:pl-6 ${
                    hasUsedCompareMode
                      ? 'pr-4 sm:pr-6 lg:pr-10 xl:pr-12'
                      : 'pr-4 lg:pr-6'
                  }`}
                >
                  <GlobalNav
                    user={user}
                    authState="authenticated"
                    mode="app"
                    className="flex items-center gap-2.5 sm:gap-3"
                  />
                </header>

                {messageViewState === 'loading' ? (
                  <ConversationLoading />
                ) : messageViewState === 'error' && messages.length === 0 ? (
                  <ConversationLoadError
                    onRetry={() => void messagesQuery.refetch()}
                  />
                ) : (
                  <MessageList
                    messages={messages}
                    onRetryGeneration={handleRetry}
                    onRateResponse={handleRateResponse}
                    responseRatingPendingIds={responseRatingPendingIds}
                    onStopGeneration={handleStopPerModel}
                    onRetryArtifact={handleRetryArtifact}
                    onOpenArtifact={handleOpenArtifact}
                    onOpenArtifacts={handleOpenArtifacts}
                    scrollRef={scrollRef}
                    hasUsedCompareMode={hasUsedCompareMode}
                    extraBottomPadding={limitReached}
                  />
                )}
              </div>

              <div
                ref={composerContainerRef}
                data-testid="chat-composer-container"
                className={`pointer-events-none absolute bottom-0 left-0 right-0 z-20 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 before:pointer-events-none before:absolute before:inset-0 before:bg-paper before:content-[''] transition-[padding] duration-200 ${
                  hasUsedCompareMode ? COMPARE_GUTTER_CLASS : 'px-4 lg:px-6'
                }`}
              >
                <div
                  className={`pointer-events-auto relative z-10 mx-auto w-full transition-[max-width] duration-200 ${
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
                    mentionsValue={composerMentions}
                    onMentionsChange={setComposerMentions}
                  />
                </div>
              </div>
            </>
          }
          canvasPane={
            <ArtifactCanvas
              summaries={artifactSummaries}
              detailsByArtifactId={artifactDetailsById}
              workspace={artifactWorkspace}
              onSelectTab={handleSelectArtifactTab}
              onVersionChange={handleArtifactVersionChange}
              onCloseTab={handleCloseArtifactTab}
              onClosePanel={handleCloseArtifactPanel}
              onBackToChat={handleCloseArtifactPanel}
              onCopy={() => undefined}
              onRememberScroll={handleRememberArtifactScroll}
              onAddMention={handleAddMentionFromCanvas}
            />
          }
        />
      </div>
      <InsufficientCreditsDialog
        open={upgradeOpen}
        onOpenChange={setUpgradeOpen}
        onViewPlans={() => {
          setUpgradeOpen(false)
          void navigate({ to: '/pricing' })
        }}
      />
    </WorkspaceShell>
  )
}
