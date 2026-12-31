import type { ModelMessage } from 'ai'
import {
  createTextStreamResponse,
  isStepCount,
  streamText,
  toTextStream,
} from 'ai'
import { and, asc, eq, inArray, isNull, or } from 'drizzle-orm'
import type { z } from 'zod'
import { nineRouter } from '../../lib/ai/9router'
import type { ArtifactStreamEvent } from '../../lib/ai/artifact-stream'
import {
  type CompareTerminalEvent,
  GENERATION_TIMEOUT_MESSAGE,
  planCompareFailure,
  planCompareTerminal,
} from '../../lib/ai/compare-terminal'
import {
  deductCompareCredits,
  deductCredits,
  refundCredits,
} from '../../lib/ai/credits'
import { settleGeneration } from '../../lib/ai/generation-settlement'
import { imagePart } from '../../lib/ai/image-part'
import {
  acquireInferenceCapacity,
  withInferenceCapacity,
} from '../../lib/ai/inference-capacity'
import { createMultiplexStream, type StreamEvent } from '../../lib/ai/multiplex'
import {
  StreamActivityTracker,
  transformSingleSseActivityStream,
} from '../../lib/ai/reasoning-activity'
import {
  hardenSseBody,
  hardenStreamingResponse,
  startSseKeepalive,
  streamingResponseHeaders,
} from '../../lib/ai/sse-hardening'
import { buildSystemPrompt } from '../../lib/ai/system-prompt'
import { isNativeDocumentKind } from '../../lib/artifacts/contracts'
import { checkUserNotBanned } from '../../lib/auth/admin-guard'
import { getAuthSession } from '../../lib/auth/session'
import { assertSkillAvailable } from '../../lib/chat/skill-availability'
import { isArtifactSkill, skillSupportsCompare } from '../../lib/chat/skills'
import { generateAiTitle } from '../../lib/chat/title'
import { db } from '../../lib/db/index'
import {
  attachments,
  comparisonRuns,
  conversations,
  creditTransactions,
  documentChunks,
  generationRuns,
  messageArtifactMentions,
  messages,
  usageRecords,
  webSources,
} from '../../lib/db/schema'
import { stripDocumentFenceFromText } from '../../lib/documents/fence-stream'
import { GENERATE_DOCUMENT_TOOL_NAME } from '../../lib/documents/tool'
import { env } from '../../lib/env.server'
import { buildResponsePartsFromAiContent } from '../../lib/generative-ui/ai-content'
import {
  createPartialResponse,
  type PartialResponse,
} from '../../lib/generative-ui/partial-response'
import {
  GENERATIVE_UI_LIMITS,
  GENERATIVE_UI_VERSION,
} from '../../lib/generative-ui/schema'
import { createGenerativeUiSseStream } from '../../lib/generative-ui/sse'
import {
  GENERATIVE_UI_TOOL_NAME,
  generativeUiTool,
  readGenerativeUiToolSpec,
} from '../../lib/generative-ui/tool'
import {
  VISUALIZATION_LIMITS,
  VISUALIZATION_VERSION,
} from '../../lib/generative-ui/visual-schema'
import {
  readVisualizationToolSpec,
  VISUALIZATION_TOOL_NAME,
  visualizationTool,
} from '../../lib/generative-ui/visual-tool'
import {
  recordModelFailure,
  recordModelSuccess,
} from '../../lib/models/provider-health'
import { retrieveContext } from '../../lib/rag/retrieve'
import { shouldExecuteWebSearch } from '../../lib/search/adaptive'
import {
  WEB_SEARCH_ERROR_MESSAGES,
  type WebSearchScope,
  type WebSearchStatusEvent,
} from '../../lib/search/lifecycle'
import {
  type NormalizedWebSource,
  normalizeWebSources,
  SEARCH_MAX_QUERY_LENGTH,
} from '../../lib/search/sources'
import { enforceRateLimit } from '../../lib/security/rate-limit'
import {
  isSearchAbortError,
  isSearchTimeoutError,
  searchProvider,
} from '../../lib/tavily/client'
import {
  RATE_LIMIT_CHAT_PER_MINUTE,
  RATE_LIMIT_COMPARE_PER_MINUTE,
  RATE_LIMIT_WINDOW_MS,
  TAVILY_MAX_RESULTS,
} from '../../lib/utils/constants'
import {
  AppError,
  getZonaError,
  throwZonaError,
  type UsageLike,
} from '../../lib/utils/errors'
import { logServerEvent, logServerFailure } from '../../lib/utils/server-log'
import { generateTitle } from '../../lib/utils/title'
import { type chatSchema, compareSchema } from '../../lib/utils/validation'
import { resolveGenerativeUiStrategy } from '../generative-ui'
import { buildArtifactCatalogContext } from './artifact-catalog-context'
import {
  type ArtifactMentionSource,
  buildMentionContext,
  loadArtifactMentionSources,
  persistArtifactMentions,
  type ResolvedArtifactMention,
  resolveArtifactMentions,
} from './artifact-mentions'
import {
  listConversationArtifactSummaries,
  listConversationDocumentSpecs,
} from './artifact-repository'
import { finalizeTerminalRun, retryArtifactGenerationCore } from './artifacts'
import { validateCompareModelsAvailability } from './compare'
import {
  assertConversationMessageLimit,
  checkConversationMessageLimit,
} from './conversation-limits'
import {
  createDocumentFenceRunner,
  createRunDocumentController,
} from './document-execution'
import { getAccountPlanAndCredits } from './entitlement'
import { buildModelHistory, messageTimeline } from './history'
import { requireVisionCapable, resolveInferenceModel } from './inference-model'

const generativeUiTools = {
  [GENERATIVE_UI_TOOL_NAME]: generativeUiTool,
  [VISUALIZATION_TOOL_NAME]: visualizationTool,
}

async function loadArtifactCatalogContext({
  userId,
  conversationId,
}: {
  userId: string
  conversationId: string
}): Promise<string> {
  const summaries = await listConversationArtifactSummaries({
    userId,
    conversationId,
  })
  if (summaries.length === 0) return ''
  const hasNativeDocs = summaries.some((s) => isNativeDocumentKind(s.kind))
  const documentSpecs = hasNativeDocs
    ? await listConversationDocumentSpecs({ userId, conversationId })
    : undefined
  return buildArtifactCatalogContext(summaries, documentSpecs)
}

const GENERATION_TIMEOUT_EVENT = {
  type: 'generation-error',
  error: GENERATION_TIMEOUT_MESSAGE,
  code: 'ERR-004',
} as const

const EMPTY_ANSWER_ERROR = planCompareFailure({
  timedOut: false,
  finishReason: 'stop',
})

export async function autoTitleConversation(
  convId: string,
  prompt: string,
): Promise<void> {
  try {
    const release = acquireInferenceCapacity()
    let aiTitle: string | null = null
    if (release) {
      try {
        aiTitle = await generateAiTitle({ prompt })
      } finally {
        release()
      }
    }
    const title = aiTitle ?? generateTitle(prompt)
    await db
      .update(conversations)
      .set({ title })
      .where(
        and(
          eq(conversations.id, convId),
          or(isNull(conversations.title), eq(conversations.title, 'New Chat')),
        ),
      )
  } catch {
    // titling is best-effort; placeholder remains
  }
}

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/chat.ts is server-only')
}

export const controllers = new Map<string, AbortController>()
const cancelledGenerations = new Set<string>()
const activeResponses = new Map<
  string,
  { messageId: string; response: PartialResponse }
>()

function trackResponse(genId: string, messageId: string): PartialResponse {
  const response = createPartialResponse()
  activeResponses.set(genId, { messageId, response })
  return response
}

function releaseRun(genId: string) {
  controllers.delete(genId)
  cancelledGenerations.delete(genId)
  activeResponses.delete(genId)
}

/** Error class and HTTP status only: provider messages can echo request data. */
function providerDiagnostics(error: unknown): {
  errorName: string
  statusCode?: number
} {
  if (!(error instanceof Error)) return { errorName: typeof error }
  return {
    errorName: error.name,
    ...('statusCode' in error && typeof error.statusCode === 'number'
      ? { statusCode: error.statusCode }
      : {}),
  }
}

/**
 * Moves a run to failed or cancelled and stores the output it had already
 * streamed in the same statement, so no reader sees one without the other.
 */
async function settleInterruptedRun({
  genId,
  status,
  error,
}: {
  genId: string
  status: 'failed' | 'cancelled'
  error: { message: string; code: string } | null
}): Promise<boolean> {
  const tracked = activeResponses.get(genId)
  const partial = tracked?.response.snapshot() ?? null
  let won: boolean
  try {
    won = await finalizeTerminalRun({ genId, status, error, partial })
  } catch (failure) {
    if (!partial) throw failure
    // The run must still leave 'streaming' when its output cannot be stored.
    logServerFailure('inference.partial_persist_failed', {
      generationId: genId,
    })
    return finalizeTerminalRun({ genId, status, error })
  }
  if (won && partial && tracked) {
    try {
      await db
        .update(messages)
        .set({ content: partial.text })
        .where(eq(messages.id, tracked.messageId))
    } catch {
      // History reads fall back to the run content written above.
      logServerFailure('inference.partial_persist_failed', {
        generationId: genId,
      })
    }
  }
  return won
}

/** Fails and refunds a run whose provider stream ended without a final answer. */
async function settleUnansweredRun({
  genId,
  userId,
  modelId,
  amount,
  error,
  reasoningContent,
  latencyMs,
  timeToFirstTokenMs,
}: {
  genId: string
  userId: string
  modelId: string
  amount: number
  error: { message: string; code: string }
  reasoningContent: string | null
  latencyMs: number
  timeToFirstTokenMs: number | null
}) {
  const won = await settleInterruptedRun({ genId, status: 'failed', error })
  if (!won) return
  await db
    .update(generationRuns)
    .set({ reasoningContent, latencyMs, timeToFirstTokenMs })
    .where(eq(generationRuns.id, genId))
  await refundCredits({ userId, generationRunId: genId, modelId, amount })
}

function buildWebContextPrompt(sources: NormalizedWebSource[]): string {
  if (sources.length === 0) return ''
  const lines = sources.map((source) => {
    const label = source.title ?? source.domain
    const excerpt = source.snippet ?? ''
    return excerpt
      ? `[${source.position + 1}] ${label} - ${source.url}\n${excerpt}`
      : `[${source.position + 1}] ${label} - ${source.url}`
  })
  return `\n\nWeb context (cite as [1], [2]):\n${lines.join('\n\n')}`
}

async function executeNormalizedWebSearch({
  query,
  scope,
  generationRunIds,
  conversationId,
  signal,
  emit,
}: {
  query: string
  scope: WebSearchScope
  generationRunIds: string[]
  conversationId: string
  signal: AbortSignal
  emit: (event: WebSearchStatusEvent) => void
}): Promise<{
  sources: NormalizedWebSource[]
  failed: boolean
  cancelled: boolean
}> {
  const safeQuery = query.trim().slice(0, SEARCH_MAX_QUERY_LENGTH)
  if (!safeQuery) return { sources: [], failed: false, cancelled: false }

  if (signal.aborted) {
    emit({ type: 'search-status', phase: 'cancelled', scope })
    return { sources: [], failed: false, cancelled: true }
  }

  emit({ type: 'search-status', phase: 'started', scope, query: safeQuery })

  let rawResults: Array<{
    url: string
    title: string
    content: string
    score: number
    favicon?: string
    publishedDate?: string
  }>
  try {
    rawResults = await searchProvider.search(safeQuery, {
      searchDepth: 'basic',
      maxResults: TAVILY_MAX_RESULTS,
      signal,
    })
  } catch (error) {
    if (isSearchAbortError(error, signal)) {
      emit({ type: 'search-status', phase: 'cancelled', scope })
      return { sources: [], failed: false, cancelled: true }
    }
    logServerFailure('search.request_failed')
    const reason = isSearchTimeoutError(error) ? 'timeout' : 'unavailable'
    emit({
      type: 'search-status',
      phase: 'failed',
      scope,
      reason,
      message: WEB_SEARCH_ERROR_MESSAGES[reason],
    })
    return { sources: [], failed: true, cancelled: false }
  }

  if (signal.aborted) {
    emit({ type: 'search-status', phase: 'cancelled', scope })
    return { sources: [], failed: false, cancelled: true }
  }

  const normalized = normalizeWebSources(rawResults, {
    maxResults: TAVILY_MAX_RESULTS,
  })
  if (normalized.length === 0) {
    emit({ type: 'search-status', phase: 'empty', scope, query: safeQuery })
    return { sources: [], failed: false, cancelled: false }
  }

  try {
    for (const runId of generationRunIds) {
      for (const source of normalized) {
        await db.insert(webSources).values({
          generationRunId: runId,
          conversationId,
          url: source.url,
          title: source.title ?? '',
          snippet: source.snippet ?? '',
          score: source.score ?? 0,
          position: source.position,
        })
      }
    }
  } catch {
    logServerFailure('search.persist_failed')
  }

  emit({
    type: 'search-status',
    phase: 'completed',
    scope,
    query: safeQuery,
    resultCount: normalized.length,
    sources: normalized,
  })
  return { sources: normalized, failed: false, cancelled: false }
}

async function failChatGeneration({
  genId,
  userId,
  modelId,
  amount,
  signal,
}: {
  genId: string
  userId: string
  modelId: string
  amount: number
  signal: AbortSignal
}) {
  const timedOut =
    signal.reason instanceof DOMException &&
    signal.reason.name === 'TimeoutError'
  const cancelled =
    !timedOut && (signal.aborted || cancelledGenerations.has(genId))
  const code = timedOut ? 'ERR-004' : 'ERR-001'
  try {
    const won = await settleInterruptedRun({
      genId,
      status: cancelled ? 'cancelled' : 'failed',
      error: cancelled ? null : { code, message: getZonaError(code).message },
    })
    if (won) {
      await refundCredits({ userId, generationRunId: genId, modelId, amount })
    }
  } catch {
    logServerFailure('inference.settlement_failed')
  } finally {
    releaseRun(genId)
  }
}

function createIdleGenerationTimeoutHandler({
  genId,
  userId,
  modelId,
  amount,
  abortController,
}: {
  genId: string
  userId: string
  modelId: string
  amount: number
  abortController: AbortController
}): () => Promise<void> {
  let triggered = false
  return async () => {
    if (triggered) return
    triggered = true
    logServerEvent('inference.idle_timeout', {
      generationId: genId,
      modelId,
    })
    const timeoutReason = new DOMException(
      'Generation timed out',
      'TimeoutError',
    )
    // Settle ERR-004 first so a late onError/onFinish from the aborted provider
    // cannot win the terminal transition with ERR-001.
    await failChatGeneration({
      genId,
      userId,
      modelId,
      amount,
      signal: AbortSignal.abort(timeoutReason),
    })
    abortController.abort(timeoutReason)
  }
}

async function waitForOneCompareGenerationTerminal(
  genId: string,
  timeoutMs = env.GENERATION_TIMEOUT_MS + 10_000,
): Promise<string> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const [row] = await db
      .select({ status: generationRuns.status })
      .from(generationRuns)
      .where(eq(generationRuns.id, genId))
    if (row && row.status !== 'streaming') return row.status
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error(`Generation ${genId} did not reach terminal in time`)
}

export async function settleComparisonRunBarrier(
  comparisonRunId: string,
  generationIds: string[],
  timeoutMs = env.GENERATION_TIMEOUT_MS + 10_000,
): Promise<string> {
  await Promise.allSettled(
    generationIds.map((genId) =>
      waitForOneCompareGenerationTerminal(genId, timeoutMs),
    ),
  )
  const gens = await db
    .select({ status: generationRuns.status })
    .from(generationRuns)
    .where(eq(generationRuns.comparisonRunId, comparisonRunId))
  if (gens.length === 0) return 'running'
  const terminal = gens.filter((g) => g.status !== 'streaming')
  if (terminal.length !== gens.length) return 'running'
  const statuses = gens.map((g) => g.status)
  const completed = statuses.filter((s) => s === 'completed').length
  const failed = statuses.filter((s) => s === 'failed').length
  const cancelled = statuses.filter((s) => s === 'cancelled').length
  let finalStatus: string
  if (gens.length > 0 && completed === gens.length) finalStatus = 'completed'
  else if (gens.length > 0 && failed === gens.length) finalStatus = 'failed'
  else if (gens.length > 0 && cancelled === gens.length)
    finalStatus = 'cancelled'
  else finalStatus = 'partial_failure'
  await db
    .update(comparisonRuns)
    .set({ status: finalStatus, completedAt: new Date() })
    .where(eq(comparisonRuns.id, comparisonRunId))
  return finalStatus
}

// Core logic testable without Start context
export async function sendMessageCore({
  data,
  request,
}: {
  data: z.infer<typeof chatSchema>
  request: Request
}): Promise<Response> {
  const session = await getAuthSession(request)
  checkUserNotBanned(session.user)
  const userId = session.user.id
  assertSkillAvailable(data.skillId ?? 'none')

  // Rate limit before any DB write / credit deduction (SECURITY.md §13)
  enforceRateLimit({
    key: `chat:${userId}`,
    limit: RATE_LIMIT_CHAT_PER_MINUTE,
    windowMs: RATE_LIMIT_WINDOW_MS,
  })

  if (isArtifactSkill(data.skillId)) {
    throw new AppError(
      'Skill artifact hanya tersedia melalui pembuatan artifact.',
      400,
      'ERR-003',
    )
  }
  // The single-AI stream enforces its own idle deadline, reset on each chunk.
  return withInferenceCapacity(
    request,
    1,
    (signal) => sendMessageWithinCapacity(data, userId, signal),
    { timeoutMs: 0 },
  )
}

async function sendMessageWithinCapacity(
  data: z.infer<typeof chatSchema>,
  userId: string,
  signal: AbortSignal,
) {
  const { credits: currentCredits, planId } =
    await getAccountPlanAndCredits(userId)

  const resolvedModel = await resolveInferenceModel({
    modelId: data.modelId,
    prompt: data.content,
    credits: currentCredits,
    planId,
  })
  const input = data
  const routerModelId = resolvedModel.routerModelId
  const cost = resolvedModel.cost
  const routingReason = resolvedModel.reason
  if (currentCredits < cost) {
    throwZonaError('ERR-019')
  }

  const requestedConvId = input.conversationId
  let conversationTitle: string | null | undefined
  if (requestedConvId) {
    const precheck = await checkConversationMessageLimit({
      conversationId: requestedConvId,
      userId,
      planId,
    })
    conversationTitle = precheck.conversation.title
  }

  if (input.artifactMentions?.some((m) => m.mode === 'revise')) {
    throw new AppError(
      'Mention revise tidak diizinkan pada chat biasa. Gunakan operasi revisi.',
      400,
      'ERR-003',
    )
  }

  let mentionSources: ArtifactMentionSource[] = []
  let resolvedMentions: ResolvedArtifactMention[] = []
  if (input.artifactMentions?.length) {
    if (!requestedConvId) {
      throw new AppError(
        'Conversation required for artifact mentions',
        400,
        'ERR-003',
      )
    }
    resolvedMentions = await resolveArtifactMentions({
      userId,
      conversationId: requestedConvId,
      mentions: input.artifactMentions,
    })
    mentionSources = await loadArtifactMentionSources(resolvedMentions)
  }

  let catalogContext = ''
  if (requestedConvId && !input.artifactMentions?.length) {
    catalogContext = await loadArtifactCatalogContext({
      userId,
      conversationId: requestedConvId,
    })
  }

  const fileParts: Array<{ type: 'file'; data: string; mediaType: string }> = []
  if (input.attachmentIds?.length) {
    if (!requestedConvId) {
      throw new AppError('Attachment not in conversation', 400, 'ERR-003')
    }
    const atts = await db
      .select()
      .from(attachments)
      .where(
        and(
          inArray(attachments.id, input.attachmentIds),
          eq(attachments.userId, userId),
        ),
      )
    if (atts.length !== input.attachmentIds.length) {
      throw new AppError('Forbidden', 403, 'ERR-003')
    }
    for (const a of atts) {
      if (a.conversationId !== requestedConvId) {
        throw new AppError('Attachment not in conversation', 400, 'ERR-003')
      }
    }
    const hasImage = atts.some((a) => a.mimeType.startsWith('image/'))
    if (hasImage) await requireVisionCapable(routerModelId)
    const { getObject } = await import('../../lib/r2/client')
    for (const a of atts.filter((x) => x.mimeType.startsWith('image/'))) {
      const { body } = await getObject({
        bucket: a.r2Bucket,
        key: a.r2Key,
      })
      fileParts.push(imagePart(body, a.mimeType))
    }
  }

  const genId = crypto.randomUUID()
  const startedAt = new Date()
  let firstTokenAt: number | null = null
  const startTime = Date.now()

  const accepted = await db.transaction(async (tx) => {
    let resolvedConvId = requestedConvId
    let resolvedTitle = conversationTitle
    if (resolvedConvId) {
      const checked = await assertConversationMessageLimit({
        tx,
        conversationId: resolvedConvId,
        userId,
      })
      resolvedTitle = checked.conversation.title
      await tx
        .update(conversations)
        .set({ updatedAt: new Date() })
        .where(
          and(
            eq(conversations.id, resolvedConvId),
            eq(conversations.userId, userId),
          ),
        )
    } else {
      const [conv] = await tx
        .insert(conversations)
        .values({
          userId,
          title: 'New Chat',
          mode: 'normal',
        })
        .returning()
      resolvedConvId = conv.id
      resolvedTitle = conv.title
    }

    const [userMsg] = await tx
      .insert(messages)
      .values({
        conversationId: resolvedConvId,
        role: 'user',
        content: input.content,
      })
      .returning()

    if (resolvedMentions.length > 0) {
      await persistArtifactMentions(tx, {
        messageId: userMsg.id,
        conversationId: resolvedConvId,
        mentions: resolvedMentions,
      })
    }

    if (input.attachmentIds?.length) {
      for (const id of input.attachmentIds) {
        await tx
          .update(attachments)
          .set({ messageId: userMsg.id })
          .where(
            and(
              eq(attachments.id, id),
              eq(attachments.userId, userId),
              eq(attachments.conversationId, resolvedConvId),
              isNull(attachments.messageId),
            ),
          )
      }
    }

    const [createdAssistantMsg] = await tx
      .insert(messages)
      .values({
        conversationId: resolvedConvId,
        role: 'assistant',
        content: '',
      })
      .returning()

    await tx.insert(generationRuns).values({
      id: genId,
      messageId: createdAssistantMsg.id,
      requestMessageId: userMsg.id,
      conversationId: resolvedConvId,
      modelId: input.modelId,
      routerModelId,
      skillId: input.skillId,
      status: 'streaming',
      startedAt,
    })

    signal.throwIfAborted()
    await deductCredits({
      userId,
      generationRunId: genId,
      modelId: input.modelId,
      amount: cost,
      tx,
    })

    return {
      convId: resolvedConvId,
      conversationTitle: resolvedTitle,
      assistantMsg: createdAssistantMsg,
    }
  })

  const convId = accepted.convId
  const assistantMsg = accepted.assistantMsg
  const shouldAutoTitle =
    !input.conversationId ||
    accepted.conversationTitle === null ||
    accepted.conversationTitle === 'New Chat'
  if (shouldAutoTitle) {
    void autoTitleConversation(convId, input.content)
  }

  const aiMessages: ModelMessage[] = (await buildModelHistory(convId)).filter(
    (m) => !(m.role === 'assistant' && m.content === ''),
  )
  if (mentionSources.length > 0) {
    const mentionContextMsg = buildMentionContext(mentionSources)
    const lastUserIdx = aiMessages.findLastIndex((m) => m.role === 'user')
    if (lastUserIdx >= 0) {
      aiMessages.splice(lastUserIdx, 0, mentionContextMsg)
    } else {
      aiMessages.push(mentionContextMsg)
    }
  }

  let ragContext: string[] = []
  try {
    const hasChunks =
      (
        await db
          .select()
          .from(documentChunks)
          .where(eq(documentChunks.conversationId, convId))
          .limit(1)
      ).length > 0
    if (hasChunks || input.attachmentIds?.length) {
      ragContext = await retrieveContext({
        conversationId: convId,
        query: input.content,
      })
    }
  } catch {
    logServerFailure('document.retrieval_failed')
  }
  let ragSuffix = ''
  if (ragContext.length) {
    const joined = ragContext.map((c, i) => `[${i + 1}] ${c}`).join('\n\n')
    const truncated = joined.length > 4000 ? joined.slice(0, 4000) : joined
    ragSuffix = `\n\nContext from documents:\n${truncated}`
  }

  const willSearch = shouldExecuteWebSearch(
    input.content,
    Boolean(input.enableWebSearch),
  )
  const generativeUiStrategy = await resolveGenerativeUiStrategy({
    modelId: input.modelId,
    skillId: input.skillId,
  })
  const abortController = new AbortController()
  controllers.set(genId, abortController)
  const partialResponse = trackResponse(genId, assistantMsg.id)
  const generationSignal = AbortSignal.any([signal, abortController.signal])
  const idleDeadlineOptions = {
    idleTimeoutMs: env.GENERATION_TIMEOUT_MS,
    timeoutEvent: GENERATION_TIMEOUT_EVENT,
    onIdleTimeout: createIdleGenerationTimeoutHandler({
      genId,
      userId,
      modelId: input.modelId,
      amount: cost,
      abortController,
    }),
  }

  if (fileParts.length) {
    for (let i = aiMessages.length - 1; i >= 0; i--) {
      if (aiMessages[i].role === 'user') {
        const current = aiMessages[i]
        if (typeof current.content === 'string') {
          current.content = [
            { type: 'text', text: input.content },
            ...fileParts,
          ] as ModelMessage['content']
        }
        break
      }
    }
  }

  const startSingleModelStream = (sources: NormalizedWebSource[]) => {
    const hasWeb = sources.length > 0
    const useNativeTools = generativeUiStrategy === 'native-tools'
    const nativeDocumentStrategy: 'native-tools' | 'structured-text' =
      useNativeTools ? 'native-tools' : 'structured-text'
    let emitArtifactEvent: ((event: ArtifactStreamEvent) => void) | null = null
    const documentController = createRunDocumentController({
      userId,
      conversationId: convId,
      messageId: assistantMsg.id,
      generationId: genId,
      modelId: input.modelId,
      routerModelId,
      signal: generationSignal,
      onEvent: (event) => emitArtifactEvent?.(event),
    })
    let emittedCleanDelta = false
    const fenceRunner = useNativeTools
      ? null
      : createDocumentFenceRunner({
          controller: documentController,
          generationId: genId,
          modelId: input.modelId,
          routerModelId,
          signal: generationSignal,
          onEvent: (event) => emitArtifactEvent?.(event),
          onText: (delta) => {
            if (!delta) return
            emittedCleanDelta = true
            activeSingleSend?.({ type: 'text-delta', delta })
          },
        })
    let activeSingleSend: ((payload: unknown) => void) | null = null
    const systemPrompt =
      buildSystemPrompt({
        skillId: input.skillId,
        hasWebSources: hasWeb,
        generativeUi: generativeUiStrategy,
        nativeDocuments: nativeDocumentStrategy,
      }) +
      ragSuffix +
      buildWebContextPrompt(sources) +
      (catalogContext ? `\n\n${catalogContext}` : '')
    const result = streamText({
      model: nineRouter(routerModelId),
      system: systemPrompt,
      messages: aiMessages,
      tools: useNativeTools
        ? {
            ...generativeUiTools,
            [GENERATE_DOCUMENT_TOOL_NAME]: documentController.buildTool(),
          }
        : undefined,
      stopWhen: useNativeTools ? isStepCount(4) : undefined,
      maxRetries: useNativeTools ? 0 : undefined,
      abortSignal: generationSignal,
      onAbort: () =>
        failChatGeneration({
          genId,
          userId,
          modelId: input.modelId,
          amount: cost,
          signal: generationSignal,
        }),
      onChunk: (event) => {
        if (firstTokenAt === null) {
          firstTokenAt = Date.now()
          logServerEvent('inference.first_byte', {
            generationId: genId,
            modelId: input.modelId,
          })
        }
        partialResponse.add(event?.chunk)
      },
      onFinish: async ({
        content,
        text,
        usage,
        reasoningText,
        finishReason,
      }) => {
        if (fenceRunner) {
          fenceRunner.flush()
          await fenceRunner.waitForCompletion()
        }
        const latencyMs = Date.now() - startTime
        const ttft = firstTokenAt ? firstTokenAt - startTime : null
        const assembled = buildResponsePartsFromAiContent(content, text)
        const finalText = stripDocumentFenceFromText(assembled.text)
        const hasDocument = Boolean(documentController.committedArtifact)
        const hasFinalAnswer =
          (finishReason !== 'error' || hasDocument) &&
          (finalText.trim().length > 0 ||
            assembled.hasRenderableParts ||
            hasDocument)
        if (hasFinalAnswer) {
          recordModelSuccess(routerModelId)
        } else {
          recordModelFailure(routerModelId)
          logServerFailure('inference.empty_response', {
            stage: 'generation',
            modelId: input.modelId,
            generationId: genId,
            category:
              finishReason === 'error'
                ? 'provider_failure'
                : finishReason === 'length'
                  ? 'truncated'
                  : 'invalid_model_output',
          })
        }
        try {
          const u = usage as UsageLike
          if (hasFinalAnswer) {
            const completedRows = await db
              .update(generationRuns)
              .set({
                content: finalText,
                contentParts:
                  assembled.parts.length > 0 ? assembled.parts : null,
                reasoningContent: reasoningText ?? null,
                promptTokens: u?.inputTokens ?? u?.promptTokens ?? null,
                completionTokens:
                  u?.outputTokens ?? u?.completionTokens ?? null,
                totalTokens: u?.totalTokens ?? null,
                latencyMs,
                timeToFirstTokenMs: ttft,
                status: 'completed',
                completedAt: new Date(),
              })
              .where(
                and(
                  eq(generationRuns.id, genId),
                  eq(generationRuns.status, 'streaming'),
                ),
              )
              .returning({ id: generationRuns.id })
            if (completedRows.length === 0) return

            await db
              .update(messages)
              .set({ content: finalText })
              .where(eq(messages.id, assistantMsg.id))

            if (usage) {
              await db.insert(usageRecords).values({
                userId,
                generationRunId: genId,
                modelId: input.modelId,
                promptTokens: u.inputTokens ?? u.promptTokens ?? 0,
                completionTokens: u.outputTokens ?? u.completionTokens ?? 0,
                totalTokens: u.totalTokens ?? 0,
              })
            }
          } else {
            await settleUnansweredRun({
              genId,
              userId,
              modelId: input.modelId,
              amount: cost,
              error: EMPTY_ANSWER_ERROR,
              reasoningContent: reasoningText ?? null,
              latencyMs,
              timeToFirstTokenMs: ttft,
            })
          }
        } catch {
          logServerFailure('inference.settlement_failed')
        } finally {
          releaseRun(genId)
        }
      },
      onError: async ({ error }) => {
        recordModelFailure(routerModelId)
        logServerFailure('inference.single_failed', {
          stage: 'provider',
          modelId: input.modelId,
          generationId: genId,
          category: 'provider_failure',
          ...providerDiagnostics(error),
        })
        try {
          const won = await settleInterruptedRun({
            genId,
            status: 'failed',
            error: {
              message: getZonaError('ERR-001').message,
              code: 'ERR-001',
            },
          })
          if (won) {
            await refundCredits({
              userId,
              generationRunId: genId,
              modelId: input.modelId,
              amount: cost,
            })
          }
        } catch {
          logServerFailure('inference.settlement_failed')
        } finally {
          releaseRun(genId)
        }
      },
    })
    return {
      result,
      useNativeTools,
      documentController,
      fenceRunner,
      setEmitter: (send: ((payload: unknown) => void) | null) => {
        activeSingleSend = send
        emitArtifactEvent = send
      },
      consumeEmittedFlag: () => {
        const value = emittedCleanDelta
        emittedCleanDelta = false
        return value
      },
    }
  }

  if (willSearch) {
    const encoder = new TextEncoder()
    const streamHeaders = streamingResponseHeaders(
      {
        'Content-Type': 'text/event-stream',
        'X-Generation-Id': genId,
        'X-Conversation-Id': convId,
        'X-Router-Model-Id': routerModelId,
        ...(routingReason ? { 'X-Routing-Reason': routingReason } : {}),
      },
      true,
    )
    let sseClosed = false
    let stopSseKeepalive: (() => void) | null = null
    let activeReader: ReadableStreamDefaultReader<unknown> | null = null
    let idleTimer: ReturnType<typeof setTimeout> | undefined
    const { promise: idleDeadline, resolve: onIdleDeadline } =
      Promise.withResolvers<'idle'>()
    const armIdle = () => {
      if (!(env.GENERATION_TIMEOUT_MS > 0)) return
      clearTimeout(idleTimer)
      idleTimer = setTimeout(() => {
        idleTimer = undefined
        onIdleDeadline('idle')
      }, env.GENERATION_TIMEOUT_MS)
      idleTimer.unref?.()
    }
    const disarmIdle = () => {
      clearTimeout(idleTimer)
      idleTimer = undefined
    }

    const sseStream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const write = (chunk: Uint8Array) => {
          if (sseClosed) return
          try {
            controller.enqueue(chunk)
          } catch {
            sseClosed = true
          }
        }
        const send = (payload: unknown) => {
          write(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`))
        }
        stopSseKeepalive = startSseKeepalive({ write })
        try {
          const searchOutcome = await executeNormalizedWebSearch({
            query: input.content,
            scope: 'single',
            generationRunIds: [genId],
            conversationId: convId,
            signal: generationSignal,
            emit: send,
          })
          if (searchOutcome.cancelled || generationSignal.aborted) {
            await failChatGeneration({
              genId,
              userId,
              modelId: input.modelId,
              amount: cost,
              signal: generationSignal,
            })
            return
          }

          const {
            result,
            useNativeTools,
            documentController,
            fenceRunner,
            setEmitter,
            consumeEmittedFlag,
          } = startSingleModelStream(searchOutcome.sources)
          logServerEvent('inference.stream_started', {
            generationId: genId,
            modelId: input.modelId,
          })

          if (useNativeTools) {
            const upstream = createGenerativeUiSseStream(result.fullStream, {
              heartbeatMs: 0,
              registerEmit: setEmitter,
              hasArtifact: () => Boolean(documentController.committedArtifact),
            })
            const reader = upstream.getReader()
            activeReader = reader
            let idleTimedOut = false
            armIdle()
            try {
              while (!sseClosed) {
                const next = await Promise.race([reader.read(), idleDeadline])
                if (next === 'idle') {
                  idleTimedOut = true
                  disarmIdle()
                  await idleDeadlineOptions.onIdleTimeout()
                  send(GENERATION_TIMEOUT_EVENT)
                  break
                }
                const { done, value } = next
                if (done) break
                armIdle()
                write(value)
              }
            } finally {
              disarmIdle()
              activeReader = null
              if (idleTimedOut) {
                void reader.cancel().catch(() => {})
              } else {
                try {
                  reader.releaseLock()
                } catch {}
              }
            }
            return
          }

          const anyResult = result as {
            fullStream?: ReadableStream<unknown>
            textStream?: ReadableStream<string>
            stream?: ReadableStream<unknown>
          }
          const sourceStream = anyResult.fullStream
            ? anyResult.fullStream
            : anyResult.textStream
              ? anyResult.textStream
              : anyResult.stream
          if (sourceStream) {
            const reader = sourceStream.getReader()
            activeReader = reader
            const activityTracker = new StreamActivityTracker({
              scope: 'single',
            })
            let sawTerminal = false
            let idleTimedOut = false
            setEmitter(send)
            armIdle()
            try {
              while (!sseClosed) {
                const next = await Promise.race([reader.read(), idleDeadline])
                if (next === 'idle') {
                  idleTimedOut = true
                  disarmIdle()
                  activityTracker.onTerminal('abort')
                  await idleDeadlineOptions.onIdleTimeout()
                  send(GENERATION_TIMEOUT_EVENT)
                  sawTerminal = true
                  break
                }
                const { done, value } = next
                if (done) break
                armIdle()
                if (typeof value === 'string') {
                  if (value) {
                    for (const event of activityTracker.onContentStart()) {
                      send(event)
                    }
                    if (fenceRunner) {
                      fenceRunner.push(value)
                      consumeEmittedFlag()
                    } else {
                      send({ type: 'text-delta', delta: value })
                    }
                  }
                } else if (value && typeof value === 'object') {
                  const v = value as Record<string, unknown>
                  if (v.type === 'reasoning-start') {
                    for (const event of activityTracker.onReasoningStart()) {
                      send(event)
                    }
                  } else if (
                    v.type === 'reasoning-delta' ||
                    v.type === 'reasoning'
                  ) {
                    const rText =
                      typeof v.text === 'string'
                        ? v.text
                        : typeof v.delta === 'string'
                          ? v.delta
                          : typeof v.textDelta === 'string'
                            ? v.textDelta
                            : undefined
                    for (const event of activityTracker.onReasoningDelta(
                      rText,
                    )) {
                      send(event)
                    }
                  } else if (v.type === 'reasoning-end') {
                    for (const event of activityTracker.onReasoningEnd()) {
                      send(event)
                    }
                  } else if (
                    v.type === 'tool-input-start' ||
                    v.type === 'tool-call'
                  ) {
                    for (const event of activityTracker.onToolActivityStart()) {
                      send(event)
                    }
                  } else if (
                    v.type === 'tool-result' ||
                    v.type === 'tool-error'
                  ) {
                    for (const event of activityTracker.onToolActivityEnd()) {
                      send(event)
                    }
                  } else if (v.type === 'text-delta') {
                    const delta =
                      typeof v.text === 'string'
                        ? v.text
                        : typeof v.textDelta === 'string'
                          ? v.textDelta
                          : ''
                    if (delta) {
                      for (const event of activityTracker.onContentStart()) {
                        send(event)
                      }
                      if (fenceRunner) {
                        fenceRunner.push(delta)
                        consumeEmittedFlag()
                      } else {
                        send({ type: 'text-delta', delta })
                      }
                    }
                  } else if (v.type === 'error' || v.type === 'abort') {
                    sawTerminal = true
                    activityTracker.onTerminal(v.type)
                    send({
                      type: 'generation-error',
                      error: 'Model gagal merespons.',
                      code: 'ERR-001',
                    })
                  } else if (v.type === 'finish') {
                    sawTerminal = true
                    if (fenceRunner) {
                      fenceRunner.flush()
                      await fenceRunner.waitForCompletion()
                    }
                    if (v.finishReason === 'error') {
                      activityTracker.onTerminal('error')
                      send({
                        type: 'generation-error',
                        error: 'Model gagal merespons.',
                        code: 'ERR-001',
                      })
                    } else {
                      for (const event of activityTracker.onTerminal(
                        'finish',
                      )) {
                        send(event)
                      }
                      send({
                        type: 'generation-finish',
                        finishReason:
                          typeof v.finishReason === 'string'
                            ? v.finishReason
                            : 'stop',
                      })
                    }
                  }
                }
              }
              if (!idleTimedOut && !sawTerminal && !sseClosed) {
                if (fenceRunner) {
                  fenceRunner.flush()
                  await fenceRunner.waitForCompletion()
                }
                for (const event of activityTracker.onTerminal('finish')) {
                  send(event)
                }
                send({ type: 'generation-finish', finishReason: 'stop' })
              }
            } finally {
              setEmitter(null)
              disarmIdle()
              activeReader = null
              if (idleTimedOut) {
                void reader.cancel().catch(() => {})
              } else {
                try {
                  reader.releaseLock()
                } catch {}
              }
            }
          }
        } catch {
          logServerFailure('inference.single_failed', {
            stage: 'response_contract',
            modelId: input.modelId,
            generationId: genId,
            category: 'runtime_exception',
          })
          await failChatGeneration({
            genId,
            userId,
            modelId: input.modelId,
            amount: cost,
            signal: generationSignal,
          })
          if (!sseClosed) {
            send({
              type: 'generation-error',
              error: 'Model gagal merespons.',
              code: 'ERR-001',
            })
          }
        } finally {
          disarmIdle()
          stopSseKeepalive?.()
          stopSseKeepalive = null
          if (!sseClosed) {
            sseClosed = true
            try {
              controller.close()
            } catch {}
          }
        }
      },
      cancel() {
        sseClosed = true
        disarmIdle()
        stopSseKeepalive?.()
        stopSseKeepalive = null
        abortController.abort()
        if (activeReader) {
          void activeReader.cancel().catch(() => {})
        }
      },
    })
    return new Response(sseStream, { headers: streamHeaders })
  }

  try {
    signal.throwIfAborted()
    const {
      result,
      useNativeTools,
      documentController,
      fenceRunner,
      setEmitter,
      consumeEmittedFlag,
    } = startSingleModelStream([])

    if (!useNativeTools && !('fullStream' in result && result.fullStream)) {
      // cast boundary: AI SDK / test mock StreamTextResult variance
      const anyResult = result as {
        toUIMessageStreamResponse?: (opts?: unknown) => Response
        toTextStreamResponse?: () => Response
        stream?: ReadableStream
      }
      const streamHeaders = {
        'X-Generation-Id': genId,
        'X-Conversation-Id': convId,
        'X-Router-Model-Id': routerModelId,
        ...(routingReason ? { 'X-Routing-Reason': routingReason } : {}),
      }
      let response: Response | undefined
      if (typeof anyResult.toUIMessageStreamResponse === 'function') {
        response = anyResult.toUIMessageStreamResponse({
          headers: streamHeaders,
        })
      } else if (typeof anyResult.toTextStreamResponse === 'function') {
        response = anyResult.toTextStreamResponse()
      }
      if (!(response instanceof Response)) {
        response = createTextStreamResponse({
          stream: toTextStream({
            stream: (result as { stream: ReadableStream }).stream,
          }),
          headers: streamHeaders,
        })
      }
      const activityResponse =
        response.body &&
        (response.headers.get('content-type') ?? '').includes(
          'text/event-stream',
        )
          ? new Response(transformSingleSseActivityStream(response.body), {
              status: response.status,
              statusText: response.statusText,
              headers: response.headers,
            })
          : response
      return hardenStreamingResponse(
        activityResponse,
        { type: 'error', errorText: 'Model gagal merespons.' },
        idleDeadlineOptions,
      )
    }

    logServerEvent('inference.stream_started', {
      generationId: genId,
      modelId: input.modelId,
    })
    return new Response(
      hardenSseBody({
        upstream: createGenerativeUiSseStream(result.fullStream, {
          heartbeatMs: 0,
          registerEmit: setEmitter,
          hasArtifact: () => Boolean(documentController.committedArtifact),
          onTextDelta:
            !useNativeTools && fenceRunner
              ? (delta) => {
                  fenceRunner.push(delta)
                  return consumeEmittedFlag()
                }
              : undefined,
          beforeTerminal:
            !useNativeTools && fenceRunner
              ? async () => {
                  fenceRunner.flush()
                  await fenceRunner.waitForCompletion()
                }
              : undefined,
        }),
        terminalEvent: {
          type: 'generation-error',
          error: 'Model gagal merespons.',
          code: 'ERR-001',
        },
        ...idleDeadlineOptions,
      }),
      {
        headers: streamingResponseHeaders(
          {
            'Content-Type': 'text/event-stream',
            'X-Generation-Id': genId,
            'X-Conversation-Id': convId,
            'X-Router-Model-Id': routerModelId,
            ...(routingReason ? { 'X-Routing-Reason': routingReason } : {}),
          },
          true,
        ),
      },
    )
  } catch {
    logServerFailure('inference.single_failed', {
      stage: 'response_contract',
      modelId: input.modelId,
      generationId: genId,
      category: 'runtime_exception',
    })
    await failChatGeneration({
      genId,
      userId,
      modelId: input.modelId,
      amount: cost,
      signal,
    })
    throwZonaError(signal.aborted ? 'ERR-004' : 'ERR-001')
  }
}

export async function sendCompareMessageCore({
  data: rawData,
  request,
}: {
  data: z.infer<typeof compareSchema>
  request: Request
}): Promise<Response> {
  const data = compareSchema.parse(rawData) as z.infer<typeof compareSchema>
  const session = await getAuthSession(request)
  checkUserNotBanned(session.user)
  const userId = session.user.id
  assertSkillAvailable(data.skillId ?? 'none')

  await validateCompareModelsAvailability(data.modelIds)

  // Rate limit before any DB write / credit deduction (SECURITY.md §13)
  enforceRateLimit({
    key: `compare:${userId}`,
    limit: RATE_LIMIT_COMPARE_PER_MINUTE,
    windowMs: RATE_LIMIT_WINDOW_MS,
  })

  if (!skillSupportsCompare(data.skillId)) {
    throw new AppError(
      'Skill ini hanya tersedia untuk mode single model.',
      400,
      'ERR-003',
    )
  }
  // Each compare column enforces its own deterministic generation deadline.
  return withInferenceCapacity(
    request,
    data.modelIds.length,
    (signal) => sendCompareWithinCapacity(data, userId, signal),
    { timeoutMs: 0 },
  )
}

async function sendCompareWithinCapacity(
  data: z.infer<typeof compareSchema>,
  userId: string,
  signal: AbortSignal,
) {
  // Validate catalog eligibility and collect costs/routerIds
  const { credits: currentCredits, planId } =
    await getAccountPlanAndCredits(userId)

  const costs: number[] = []
  const routerModelIds: string[] = []
  for (const mid of data.modelIds) {
    const resolved = await resolveInferenceModel({
      modelId: mid,
      prompt: data.content,
      credits: currentCredits,
      planId,
    })
    costs.push(resolved.cost)
    routerModelIds.push(resolved.routerModelId)
  }
  const total = costs.reduce((a, b) => a + b, 0)

  if (currentCredits < total) {
    throw new AppError(
      `Kredit tidak mencukupi. Butuh ${total} (Sisa ${currentCredits})`,
      402,
      'ERR-019',
    )
  }

  const requestedConvId = data.conversationId
  let conversationTitle: string | null | undefined
  if (requestedConvId) {
    const precheck = await checkConversationMessageLimit({
      conversationId: requestedConvId,
      userId,
      planId,
    })
    conversationTitle = precheck.conversation.title
  }

  if (data.artifactMentions?.some((m) => m.mode === 'revise')) {
    throw new AppError(
      'Mention revise tidak diizinkan pada chat biasa. Gunakan operasi revisi.',
      400,
      'ERR-003',
    )
  }

  let mentionSources: ArtifactMentionSource[] = []
  let resolvedMentions: ResolvedArtifactMention[] = []
  if (data.artifactMentions?.length) {
    if (!requestedConvId) {
      throw new AppError(
        'Conversation required for artifact mentions',
        400,
        'ERR-003',
      )
    }
    resolvedMentions = await resolveArtifactMentions({
      userId,
      conversationId: requestedConvId,
      mentions: data.artifactMentions,
    })
    mentionSources = await loadArtifactMentionSources(resolvedMentions)
  }

  let catalogContext = ''
  if (requestedConvId && !data.artifactMentions?.length) {
    catalogContext = await loadArtifactCatalogContext({
      userId,
      conversationId: requestedConvId,
    })
  }

  const fileParts: Array<{ type: 'file'; data: string; mediaType: string }> = []
  if (data.attachmentIds?.length) {
    if (!requestedConvId) {
      throw new AppError('Attachment not in conversation', 400, 'ERR-003')
    }
    const atts = await db
      .select()
      .from(attachments)
      .where(
        and(
          inArray(attachments.id, data.attachmentIds),
          eq(attachments.userId, userId),
        ),
      )
    if (atts.length !== data.attachmentIds.length) {
      throw new AppError('Forbidden', 403, 'ERR-003')
    }
    for (const a of atts) {
      if (a.conversationId !== requestedConvId) {
        throw new AppError('Attachment not in conversation', 400, 'ERR-003')
      }
    }
    const hasImage = atts.some((a) => a.mimeType.startsWith('image/'))
    if (hasImage) {
      for (const routerModelId of routerModelIds) {
        await requireVisionCapable(routerModelId)
      }
    }
    const { getObject } = await import('../../lib/r2/client')
    for (const a of atts.filter((x) => x.mimeType.startsWith('image/'))) {
      const { body } = await getObject({
        bucket: a.r2Bucket,
        key: a.r2Key,
      })
      fileParts.push(imagePart(body, a.mimeType))
    }
  }

  const genIds = data.modelIds.map(() => crypto.randomUUID())
  const startedAt = new Date()

  const accepted = await db.transaction(async (tx) => {
    let resolvedConvId = requestedConvId
    let resolvedTitle = conversationTitle
    if (resolvedConvId) {
      const checked = await assertConversationMessageLimit({
        tx,
        conversationId: resolvedConvId,
        userId,
      })
      resolvedTitle = checked.conversation.title
      await tx
        .update(conversations)
        .set({ mode: 'compare', updatedAt: new Date() })
        .where(
          and(
            eq(conversations.id, resolvedConvId),
            eq(conversations.userId, userId),
          ),
        )
    } else {
      const [conv] = await tx
        .insert(conversations)
        .values({ userId, title: 'New Chat', mode: 'compare' })
        .returning()
      resolvedConvId = conv.id
      resolvedTitle = conv.title
    }

    const [userMsg] = await tx
      .insert(messages)
      .values({
        conversationId: resolvedConvId,
        role: 'user',
        content: data.content,
      })
      .returning()

    if (resolvedMentions.length > 0) {
      await persistArtifactMentions(tx, {
        messageId: userMsg.id,
        conversationId: resolvedConvId,
        mentions: resolvedMentions,
      })
    }

    if (data.attachmentIds?.length) {
      for (const id of data.attachmentIds) {
        await tx
          .update(attachments)
          .set({ messageId: userMsg.id })
          .where(
            and(
              eq(attachments.id, id),
              eq(attachments.userId, userId),
              eq(attachments.conversationId, resolvedConvId),
              isNull(attachments.messageId),
            ),
          )
      }
    }

    const createdAssistantMessages: (typeof messages.$inferSelect)[] = []
    for (let i = 0; i < data.modelIds.length; i++) {
      const [am] = await tx
        .insert(messages)
        .values({
          conversationId: resolvedConvId,
          role: 'assistant',
          content: '',
        })
        .returning()
      createdAssistantMessages.push(am)
    }

    const [createdCompRun] = await tx
      .insert(comparisonRuns)
      .values({
        conversationId: resolvedConvId,
        userMessageId: userMsg.id,
        modelIds: data.modelIds,
        status: 'running',
      })
      .returning()

    for (let i = 0; i < data.modelIds.length; i++) {
      await tx.insert(generationRuns).values({
        id: genIds[i],
        messageId: createdAssistantMessages[i].id,
        requestMessageId: userMsg.id,
        comparisonRunId: createdCompRun.id,
        conversationId: resolvedConvId,
        modelId: data.modelIds[i],
        routerModelId: routerModelIds[i],
        skillId: data.skillId,
        status: 'streaming',
        startedAt,
      })
    }

    signal.throwIfAborted()
    await deductCompareCredits({
      userId,
      generationRunIds: genIds,
      modelIds: data.modelIds,
      costs,
      tx,
    })

    return {
      convId: resolvedConvId,
      conversationTitle: resolvedTitle,
      assistantMessages: createdAssistantMessages,
      compRun: createdCompRun,
    }
  })

  const convId = accepted.convId
  const assistantMessages = accepted.assistantMessages
  const compRun = accepted.compRun

  const shouldAutoTitle =
    !data.conversationId ||
    accepted.conversationTitle === null ||
    accepted.conversationTitle === 'New Chat'
  if (shouldAutoTitle) {
    void autoTitleConversation(convId, data.content)
  }

  const history = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, convId))
    .orderBy(...messageTimeline)

  let ragContext: string[] = []
  try {
    const hasChunks =
      (
        await db
          .select()
          .from(documentChunks)
          .where(eq(documentChunks.conversationId, convId))
          .limit(1)
      ).length > 0
    if (hasChunks || data.attachmentIds?.length) {
      ragContext = await retrieveContext({
        conversationId: convId,
        query: data.content,
      })
    }
  } catch {
    logServerFailure('document.retrieval_failed')
  }
  let ragSuffix = ''
  if (ragContext.length) {
    const joined = ragContext.map((c, i) => `[${i + 1}] ${c}`).join('\n\n')
    const truncated = joined.length > 4000 ? joined.slice(0, 4000) : joined
    ragSuffix = `\n\nContext from documents:\n${truncated}`
  }

  const willSearchCompare = shouldExecuteWebSearch(
    data.content,
    Boolean(data.enableWebSearch),
  )
  const generativeUiStrategies = await Promise.all(
    data.modelIds.map((modelId) =>
      resolveGenerativeUiStrategy({ modelId, skillId: data.skillId }),
    ),
  )
  const basePromptSuffix =
    ragSuffix + (catalogContext ? `\n\n${catalogContext}` : '')
  const makeSystemPromptFor = (
    index: number,
    sources: NormalizedWebSource[],
  ) => {
    const strategy = generativeUiStrategies[index] ?? 'plain-markdown'
    return (
      buildSystemPrompt({
        skillId: data.skillId,
        hasWebSources: sources.length > 0,
        generativeUi: strategy,
        nativeDocuments:
          strategy === 'native-tools' ? 'native-tools' : 'structured-text',
      }) +
      basePromptSuffix +
      buildWebContextPrompt(sources)
    )
  }

  const aiMessages: ModelMessage[] = history
    .filter((m) => !(m.role === 'assistant' && m.content === ''))
    .map(
      (m) =>
        ({
          role: m.role as 'user' | 'assistant' | 'system',
          content: m.content,
        }) as ModelMessage,
    )
  if (mentionSources.length > 0) {
    const mentionContextMsg = buildMentionContext(mentionSources)
    const lastUserIdx = aiMessages.findLastIndex((m) => m.role === 'user')
    if (lastUserIdx >= 0) {
      aiMessages.splice(lastUserIdx, 0, mentionContextMsg)
    } else {
      aiMessages.push(mentionContextMsg)
    }
  }
  if (fileParts.length) {
    for (let i = aiMessages.length - 1; i >= 0; i--) {
      if (aiMessages[i].role === 'user') {
        const current = aiMessages[i]
        if (typeof current.content === 'string') {
          current.content = [
            { type: 'text', text: data.content },
            ...fileParts,
          ] as ModelMessage['content']
        }
        break
      }
    }
  }

  const startTimes = new Map<string, number>()
  const firstTokenAts = new Map<string, number>()
  const columnAbortControllers = data.modelIds.map((_, idx) => {
    const ac = new AbortController()
    controllers.set(genIds[idx], ac)
    return ac
  })
  const columnResponses = genIds.map((genId, idx) =>
    trackResponse(genId, assistantMessages[idx].id),
  )

  const buildCompareStreams = (
    sharedSources: NormalizedWebSource[],
  ): ReadableStream<StreamEvent>[] => {
    const built: ReadableStream<StreamEvent>[] = []
    for (let i = 0; i < data.modelIds.length; i++) {
      const genId = genIds[i]
      const modelId = data.modelIds[i]
      const routerId = routerModelIds[i]
      const assistantMsg = assistantMessages[i]
      const partialResponse = columnResponses[i]
      const strategy = generativeUiStrategies[i] ?? 'plain-markdown'
      const useNativeTools = strategy === 'native-tools'
      const systemPrompt = makeSystemPromptFor(i, sharedSources)
      const abortController = columnAbortControllers[i]
      const generationSignal = AbortSignal.any([signal, abortController.signal])
      startTimes.set(genId, Date.now())

      const stream = new ReadableStream<StreamEvent>({
        async start(controller) {
          const documentController = createRunDocumentController({
            userId,
            conversationId: convId,
            messageId: assistantMsg.id,
            generationId: genId,
            modelId,
            routerModelId: routerId,
            isCompare: true,
            comparisonRunId: compRun.id,
            signal: generationSignal,
            onEvent: (event) => {
              try {
                controller.enqueue(event as StreamEvent)
              } catch {}
            },
          })
          const fenceRunner = useNativeTools
            ? null
            : createDocumentFenceRunner({
                controller: documentController,
                generationId: genId,
                modelId,
                routerModelId: routerId,
                comparisonRunId: compRun.id,
                signal: generationSignal,
                onEvent: (event) => {
                  try {
                    controller.enqueue(event as StreamEvent)
                  } catch {}
                },
                onText: (tText) => {
                  if (!tText) return
                  accumulatedContent += tText
                  eventTypes.add('text-delta')
                  try {
                    controller.enqueue({
                      generationId: genId,
                      modelId,
                      type: 'text-delta',
                      text: tText,
                    } as StreamEvent)
                  } catch {}
                },
              })
          logServerEvent('inference.stream_started', {
            generationId: genId,
            modelId,
          })
          controller.enqueue({
            generationId: genId,
            modelId,
            type: 'generation-start',
            timestamp: Date.now(),
          } as StreamEvent)

          let accumulatedContent = ''
          let accumulatedReasoning = ''
          let finishReason = 'stop'
          let hasUiEvents = false
          let uiSpecCount = 0
          const uiSpecIds = new Set<string>()
          let visualSpecCount = 0
          const visualSpecIds = new Set<string>()
          const streamState: { errorMessage?: string } = {}
          const eventTypes = new Set<string>(['generation-start'])
          let timedOut = false
          let terminalSent = false
          const sendTerminal = (
            event: CompareTerminalEvent | { type: 'abort' },
          ) => {
            if (terminalSent) return
            terminalSent = true
            try {
              controller.enqueue({
                generationId: genId,
                modelId,
                ...event,
              } as StreamEvent)
            } catch {}
          }
          // A provider that stalls must never hold this column open forever.
          // The deadline promise settles the read/wait races even when the
          // provider ignores the abort signal.
          const DEADLINE = Symbol('compare-generation-deadline')
          const { promise: deadline, resolve: onDeadline } =
            Promise.withResolvers<typeof DEADLINE>()
          const watchdog = setTimeout(() => {
            timedOut = true
            onDeadline(DEADLINE)
            abortController.abort(
              new DOMException('Compare generation timed out', 'TimeoutError'),
            )
          }, env.GENERATION_TIMEOUT_MS)
          watchdog.unref?.()
          const readBeforeDeadline = async <T>(
            reader: ReadableStreamDefaultReader<T>,
          ) => {
            const next = await Promise.race([reader.read(), deadline])
            if (next === DEADLINE) {
              // Best-effort cleanup; never await a provider that ignores cancel.
              void reader.cancel().catch(() => {})
              throw new DOMException(
                'Compare generation timed out',
                'TimeoutError',
              )
            }
            // Only a silent provider times out: each part restarts the deadline.
            watchdog.refresh?.()
            return next
          }

          try {
            generationSignal.throwIfAborted()
            const result = streamText({
              model: nineRouter(routerId),
              system: systemPrompt,
              messages: aiMessages,
              tools: useNativeTools
                ? {
                    ...generativeUiTools,
                    [GENERATE_DOCUMENT_TOOL_NAME]:
                      documentController.buildTool(),
                  }
                : undefined,
              stopWhen: useNativeTools ? isStepCount(4) : undefined,
              maxRetries: useNativeTools ? 0 : undefined,
              abortSignal: generationSignal,
              onAbort: () =>
                failChatGeneration({
                  genId,
                  userId,
                  modelId,
                  amount: costs[i],
                  signal: generationSignal,
                }),
              onChunk: (event) => {
                if (!firstTokenAts.has(genId)) {
                  firstTokenAts.set(genId, Date.now())
                  logServerEvent('inference.first_byte', {
                    generationId: genId,
                    modelId,
                  })
                }
                partialResponse.add(event?.chunk)
              },
              onFinish: async ({
                content,
                text,
                usage,
                reasoningText,
                finishReason: fr,
              }) => {
                if (fenceRunner) {
                  fenceRunner.flush()
                  await fenceRunner.waitForCompletion()
                }
                if (fr) finishReason = fr
                const latencyMs =
                  Date.now() - (startTimes.get(genId) ?? Date.now())
                const ttft = firstTokenAts.has(genId)
                  ? (firstTokenAts.get(genId) ?? 0) -
                    (startTimes.get(genId) ?? 0)
                  : null
                const assembled = buildResponsePartsFromAiContent(
                  content,
                  text || accumulatedContent,
                )
                const finalText = stripDocumentFenceFromText(
                  assembled.text || accumulatedContent,
                )
                const finalReasoning =
                  reasoningText || accumulatedReasoning || null
                const hasDocument = Boolean(
                  documentController.committedArtifact,
                )
                // A later tool-loop step can fail after earlier steps answered.
                const settlement =
                  streamState.errorMessage && !hasDocument
                    ? 'failed'
                    : settleGeneration({
                        finalText,
                        finishReason: fr,
                        hasRenderableParts:
                          assembled.hasRenderableParts ||
                          hasUiEvents ||
                          hasDocument,
                      })
                const hasFinalAnswer = settlement === 'completed'

                console.info(
                  `[STREAM_METRICS_SERVER] modelId=${modelId} genId=${genId} hasFinalAnswer=${hasFinalAnswer} contentLength=${finalText.length} reasoningLength=${finalReasoning?.length ?? 0} finishReason=${finishReason}`,
                )

                if (hasFinalAnswer) {
                  recordModelSuccess(routerId)
                } else {
                  recordModelFailure(routerId)
                }
                try {
                  const u = usage as UsageLike
                  if (hasFinalAnswer) {
                    const completedRows = await db
                      .update(generationRuns)
                      .set({
                        content: finalText,
                        contentParts:
                          assembled.parts.length > 0 ? assembled.parts : null,
                        reasoningContent: finalReasoning,
                        promptTokens: u?.inputTokens ?? u?.promptTokens ?? null,
                        completionTokens:
                          u?.outputTokens ?? u?.completionTokens ?? null,
                        totalTokens: u?.totalTokens ?? null,
                        latencyMs,
                        timeToFirstTokenMs: ttft,
                        status: 'completed',
                        completedAt: new Date(),
                      })
                      .where(
                        and(
                          eq(generationRuns.id, genId),
                          eq(generationRuns.status, 'streaming'),
                        ),
                      )
                      .returning({ id: generationRuns.id })
                    if (completedRows.length === 0) return
                    await db
                      .update(messages)
                      .set({ content: finalText })
                      .where(eq(messages.id, assistantMsg.id))
                    if (usage) {
                      await db.insert(usageRecords).values({
                        userId,
                        generationRunId: genId,
                        modelId,
                        promptTokens: u.inputTokens ?? u.promptTokens ?? 0,
                        completionTokens:
                          u.outputTokens ?? u.completionTokens ?? 0,
                        totalTokens: u.totalTokens ?? 0,
                      })
                    }
                  } else {
                    await settleUnansweredRun({
                      genId,
                      userId,
                      modelId,
                      amount: costs[i],
                      error: planCompareFailure({
                        timedOut,
                        finishReason,
                        errorMessage: streamState.errorMessage,
                      }),
                      reasoningContent: finalReasoning,
                      latencyMs,
                      timeToFirstTokenMs: ttft,
                    })
                  }
                } catch {
                  logServerFailure('inference.settlement_failed')
                } finally {
                  releaseRun(genId)
                }
              },
              onError: ({ error }) => {
                recordModelFailure(routerId)
                logServerFailure('inference.compare_failed', {
                  stage: 'provider',
                  modelId,
                  generationId: genId,
                  category: 'provider_failure',
                  ...providerDiagnostics(error),
                })
                streamState.errorMessage = getZonaError('ERR-001').message
              },
            })

            // Consume stream to trigger onChunk/onFinish; produce reasoning-delta and text-delta events
            const anyResult = result as {
              toUIMessageStreamResponse?: (opts?: unknown) => Response
              toTextStreamResponse?: () => Response
              stream?: ReadableStream
              textStream?: ReadableStream<string>
              fullStream?: ReadableStream<unknown>
            }

            if (anyResult.fullStream) {
              const effReader = anyResult.fullStream.getReader()
              const activityTracker = new StreamActivityTracker({
                scope: 'compare',
              })
              const enqueueActivityEvents = (
                events: ReturnType<StreamActivityTracker['onReasoningStart']>,
              ) => {
                for (const event of events) {
                  controller.enqueue({
                    generationId: genId,
                    modelId,
                    ...event,
                  } as StreamEvent)
                }
              }
              try {
                while (true) {
                  const { done, value } = await readBeforeDeadline(effReader)
                  if (done) break
                  if (value && typeof value === 'object') {
                    const v = value as Record<string, unknown>
                    if (v.type === 'reasoning-start') {
                      enqueueActivityEvents(activityTracker.onReasoningStart())
                    } else if (
                      v.type === 'reasoning' ||
                      v.type === 'reasoning-delta'
                    ) {
                      const rText =
                        (v.textDelta as string) ??
                        (v.text as string) ??
                        (v.delta as string) ??
                        ''
                      if (rText) {
                        accumulatedReasoning += rText
                        eventTypes.add('reasoning-delta')
                        enqueueActivityEvents(
                          activityTracker.onReasoningDelta(rText),
                        )
                        controller.enqueue({
                          generationId: genId,
                          modelId,
                          type: 'reasoning-delta',
                          text: rText,
                        } as StreamEvent)
                      }
                    } else if (v.type === 'reasoning-end') {
                      enqueueActivityEvents(activityTracker.onReasoningEnd())
                    } else if (v.type === 'tool-input-start') {
                      enqueueActivityEvents(
                        activityTracker.onToolActivityStart(),
                      )
                    } else if (
                      v.type === 'tool-result' ||
                      v.type === 'tool-error'
                    ) {
                      enqueueActivityEvents(activityTracker.onToolActivityEnd())
                    } else if (v.type === 'text-delta') {
                      const tText =
                        (v.textDelta as string) ?? (v.text as string) ?? ''
                      if (tText) {
                        enqueueActivityEvents(activityTracker.onContentStart())
                        if (fenceRunner) {
                          fenceRunner.push(tText)
                        } else {
                          accumulatedContent += tText
                          eventTypes.add('text-delta')
                          controller.enqueue({
                            generationId: genId,
                            modelId,
                            type: 'text-delta',
                            text: tText,
                          } as StreamEvent)
                        }
                      }
                    } else if (
                      v.type === 'tool-call' &&
                      v.toolName === VISUALIZATION_TOOL_NAME
                    ) {
                      // The call arrives once its input is complete.
                      enqueueActivityEvents(activityTracker.onToolActivityEnd())
                      const visual = readVisualizationToolSpec(v.input)
                      hasUiEvents = true
                      if (!visual.ok) {
                        logServerFailure('generative_ui.spec_rejected', {
                          stage: 'validation',
                          modelId,
                          generationId: genId,
                          schemaVersion: VISUALIZATION_VERSION,
                          category: 'schema_rejection',
                        })
                      }
                      if (
                        !visual.ok ||
                        visualSpecCount >=
                          VISUALIZATION_LIMITS.maxSpecsPerMessage ||
                        visualSpecIds.has(visual.spec.id)
                      ) {
                        controller.enqueue({
                          generationId: genId,
                          modelId,
                          type: 'visual-fallback',
                        } as StreamEvent)
                      } else {
                        visualSpecIds.add(visual.spec.id)
                        visualSpecCount += 1
                        eventTypes.add('visual-spec')
                        controller.enqueue({
                          generationId: genId,
                          modelId,
                          type: 'visual-spec',
                          spec: visual.spec,
                        } as StreamEvent)
                      }
                    } else if (
                      v.type === 'tool-call' &&
                      v.toolName === GENERATIVE_UI_TOOL_NAME
                    ) {
                      enqueueActivityEvents(activityTracker.onToolActivityEnd())
                      const spec = readGenerativeUiToolSpec(v.input)
                      hasUiEvents = true
                      if (!spec.ok) {
                        logServerFailure('generative_ui.spec_rejected', {
                          stage: 'validation',
                          modelId,
                          generationId: genId,
                          schemaVersion: GENERATIVE_UI_VERSION,
                          category: 'schema_rejection',
                        })
                      }
                      if (
                        !spec.ok ||
                        uiSpecCount >=
                          GENERATIVE_UI_LIMITS.maxSpecsPerMessage ||
                        uiSpecIds.has(spec.spec.id)
                      ) {
                        controller.enqueue({
                          generationId: genId,
                          modelId,
                          type: 'ui-fallback',
                        } as StreamEvent)
                      } else {
                        uiSpecIds.add(spec.spec.id)
                        uiSpecCount += 1
                        eventTypes.add('ui-spec')
                        controller.enqueue({
                          generationId: genId,
                          modelId,
                          type: 'ui-spec',
                          spec: spec.spec,
                        } as StreamEvent)
                      }
                    } else if (v.type === 'finish') {
                      if (typeof v.finishReason === 'string') {
                        finishReason = v.finishReason
                      }
                      enqueueActivityEvents(
                        activityTracker.onTerminal(
                          finishReason === 'error' ? 'error' : 'finish',
                        ),
                      )
                    }
                  }
                }
              } finally {
                if (fenceRunner) {
                  fenceRunner.flush()
                  await fenceRunner.waitForCompletion()
                }
                activityTracker.onTerminal('abort')
                try {
                  effReader.releaseLock()
                } catch {}
              }
            } else {
              let effectiveStream: ReadableStream<
                string | Record<string, unknown>
              > | null = null
              if (typeof anyResult.textStream !== 'undefined') {
                effectiveStream = anyResult.textStream as ReadableStream<
                  string | Record<string, unknown>
                >
              } else if (anyResult.stream) {
                effectiveStream = anyResult.stream as ReadableStream<
                  string | Record<string, unknown>
                >
              }
              if (effectiveStream) {
                const effReader = effectiveStream.getReader()
                try {
                  while (true) {
                    const { done, value } = await readBeforeDeadline(effReader)
                    if (done) break
                    let deltaText: string | null = null
                    if (typeof value === 'string') deltaText = value
                    else if (value && typeof value === 'object') {
                      const v = value as Record<string, unknown>
                      if (typeof v.textDelta === 'string')
                        deltaText = v.textDelta as string
                      else if (typeof v.delta === 'string')
                        deltaText = v.delta as string
                      else if (typeof v.content === 'string')
                        deltaText = v.content as string
                    }
                    if (deltaText !== null) {
                      accumulatedContent += deltaText
                      eventTypes.add('text-delta')
                      controller.enqueue({
                        generationId: genId,
                        modelId,
                        type: 'text-delta',
                        text: deltaText,
                      } as StreamEvent)
                    }
                  }
                } finally {
                  try {
                    effReader.releaseLock()
                  } catch {}
                }
              }
            }

            const sdkFinish = await Promise.race([
              Promise.all([result.content, result.finishReason]).then(
                ([content, reason]) => {
                  const assembled = buildResponsePartsFromAiContent(
                    content,
                    accumulatedContent,
                  )
                  return {
                    finalText: stripDocumentFenceFromText(
                      assembled.text || accumulatedContent,
                    ),
                    finishReason: reason,
                    hasRenderableParts:
                      assembled.hasRenderableParts ||
                      hasUiEvents ||
                      Boolean(documentController.committedArtifact),
                  }
                },
                () => null,
              ),
              deadline.then(() => null),
            ])
            generationSignal.throwIfAborted()
            const settlement =
              streamState.errorMessage && !documentController.committedArtifact
                ? 'failed'
                : settleGeneration(sdkFinish)

            console.info(
              `[STREAM_METRICS] modelId=${modelId} genId=${genId} eventTypes=${Array.from(eventTypes).join(',')} receivedReasoning=${accumulatedReasoning.length > 0} receivedTextDelta=${accumulatedContent.length > 0} finishReason=${finishReason} settlement=${settlement} contentLength=${accumulatedContent.length}`,
            )

            if (settlement === 'failed') {
              const failure = planCompareFailure({
                timedOut,
                finishReason,
                errorMessage: streamState.errorMessage,
              })
              const won = await settleInterruptedRun({
                genId,
                status: 'failed',
                error: { message: failure.message, code: failure.code },
              })
              if (won) {
                await db
                  .update(generationRuns)
                  .set({ reasoningContent: accumulatedReasoning || null })
                  .where(eq(generationRuns.id, genId))
                await refundCredits({
                  userId,
                  generationRunId: genId,
                  modelId,
                  amount: costs[i],
                })
              }
            }

            sendTerminal(
              planCompareTerminal({
                settlement,
                timedOut,
                finishReason,
                errorMessage: streamState.errorMessage,
              }),
            )
            try {
              controller.close()
            } catch {}
            releaseRun(genId)
          } catch {
            // A user stop is not a provider failure and gets its own frame.
            const stopped = !timedOut && generationSignal.aborted
            if (!timedOut && !stopped) {
              logServerFailure('inference.compare_failed')
            }
            await failChatGeneration({
              genId,
              userId,
              modelId,
              amount: costs[i],
              signal: generationSignal,
            })
            sendTerminal(
              stopped
                ? { type: 'abort' }
                : planCompareTerminal({
                    settlement: 'failed',
                    timedOut,
                    finishReason,
                    errorMessage: streamState.errorMessage,
                  }),
            )
            try {
              controller.close()
            } catch {}
            releaseRun(genId)
          } finally {
            clearTimeout(watchdog)
          }
        },
      })
      built.push(stream)
    }
    return built
  }

  const encoder = new TextEncoder()
  const searchAbortController = new AbortController()
  let activeMultiplexReader: ReadableStreamDefaultReader<StreamEvent> | null =
    null
  let sseClosed = false
  let stopSseKeepalive: (() => void) | null = null
  const sseStream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (chunk: Uint8Array) => {
        if (sseClosed) return
        try {
          controller.enqueue(chunk)
        } catch {
          sseClosed = true
        }
      }
      const send = (payload: unknown) => {
        write(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`))
      }
      stopSseKeepalive = startSseKeepalive({ write })
      try {
        let sharedSources: NormalizedWebSource[] = []
        if (willSearchCompare) {
          let abortedColumns = 0
          const onColumnAbort = () => {
            abortedColumns += 1
            if (abortedColumns >= columnAbortControllers.length) {
              searchAbortController.abort()
            }
          }
          for (const ac of columnAbortControllers) {
            ac.signal.addEventListener('abort', onColumnAbort, { once: true })
          }
          const searchSignal = AbortSignal.any([
            signal,
            searchAbortController.signal,
          ])
          const searchOutcome = await executeNormalizedWebSearch({
            query: data.content,
            scope: 'shared',
            generationRunIds: genIds,
            conversationId: convId,
            signal: searchSignal,
            emit: (event) => {
              send({
                generationId: compRun.id,
                modelId: 'shared',
                ...event,
              })
            },
          })
          for (const ac of columnAbortControllers) {
            ac.signal.removeEventListener('abort', onColumnAbort)
          }
          if (searchOutcome.cancelled || searchSignal.aborted) {
            await Promise.allSettled(
              genIds.map((genId, idx) =>
                failChatGeneration({
                  genId,
                  userId,
                  modelId: data.modelIds[idx],
                  amount: costs[idx],
                  signal: searchSignal,
                }),
              ),
            )
            return
          }
          sharedSources = searchOutcome.sources
        }

        const multiplexed = createMultiplexStream(
          buildCompareStreams(sharedSources),
        )
        const multiplexReader = multiplexed.getReader()
        activeMultiplexReader = multiplexReader
        try {
          while (true) {
            const { done, value } = await multiplexReader.read()
            if (done) break
            if (sseClosed) break
            write(encoder.encode(`data: ${JSON.stringify(value)}\n\n`))
            if (sseClosed) break
          }
        } finally {
          activeMultiplexReader = null
          try {
            multiplexReader.releaseLock()
          } catch {}
        }
      } catch {
        for (let i = 0; i < data.modelIds.length; i++) {
          send({
            generationId: genIds[i],
            modelId: data.modelIds[i],
            type: 'generation-error',
            error: 'Model gagal merespons.',
            code: 'ERR-001',
          })
        }
      } finally {
        stopSseKeepalive?.()
        stopSseKeepalive = null
        if (!sseClosed) {
          sseClosed = true
          try {
            controller.close()
          } catch {}
        }
        // Columns have ended by now, however long they streamed.
        void settleComparisonRunBarrier(compRun.id, genIds).catch(() => {})
      }
    },
    cancel(reason) {
      sseClosed = true
      stopSseKeepalive?.()
      stopSseKeepalive = null
      searchAbortController.abort()
      for (const ac of columnAbortControllers) {
        ac.abort()
      }
      if (activeMultiplexReader) {
        return activeMultiplexReader.cancel(reason).catch(() => {})
      }
    },
  })

  return new Response(sseStream, {
    headers: streamingResponseHeaders(
      {
        'Content-Type': 'text/event-stream',
        'X-Comparison-Id': compRun.id,
        'X-Conversation-Id': convId,
      },
      true,
    ),
  })
}

export async function getComparisonRunsCore({
  conversationId,
  request,
}: {
  conversationId: string
  request: Request
}) {
  const session = await getAuthSession(request)
  checkUserNotBanned(session.user)
  const [conv] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, conversationId))
  if (!conv) throw new AppError('Not Found', 404, 'ERR-003')
  if (conv.userId !== session.user.id)
    throw new AppError('Forbidden', 403, 'ERR-003')
  const runs = await db
    .select()
    .from(comparisonRuns)
    .where(eq(comparisonRuns.conversationId, conversationId))
    .orderBy(comparisonRuns.createdAt)
  const gens = await db
    .select()
    .from(generationRuns)
    .where(eq(generationRuns.conversationId, conversationId))
  const gensByComp = new Map<string, typeof gens>()
  for (const g of gens) {
    if (!g.comparisonRunId) continue
    const arr = gensByComp.get(g.comparisonRunId) ?? []
    arr.push(g)
    gensByComp.set(g.comparisonRunId, arr)
  }
  return runs.map((r) => ({ ...r, generations: gensByComp.get(r.id) ?? [] }))
}

export async function retryGenerationCore({
  generationId,
  request,
}: {
  generationId: string
  request: Request
}) {
  const session = await getAuthSession(request)
  checkUserNotBanned(session.user)
  enforceRateLimit({
    key: `chat:${session.user.id}`,
    limit: RATE_LIMIT_CHAT_PER_MINUTE,
    windowMs: RATE_LIMIT_WINDOW_MS,
  })
  const [gen] = await db
    .select()
    .from(generationRuns)
    .where(eq(generationRuns.id, generationId))
  if (!gen) throw new AppError('Not Found', 404, 'ERR-003')
  const [conv] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, gen.conversationId))
  if (!conv || conv.userId !== session.user.id)
    throw new AppError('Forbidden', 403, 'ERR-003')
  if (gen.status !== 'failed')
    throw new AppError('Only failed generations can be retried', 400, 'ERR-003')
  assertSkillAvailable(gen.skillId ?? 'none')
  if (isArtifactSkill(gen.skillId ?? 'none')) {
    return retryArtifactGenerationCore({ generationId, request })
  }
  // The retry stream enforces its own idle deadline, reset on each chunk.
  return withInferenceCapacity(
    request,
    1,
    (signal) => retryChatWithinCapacity(gen, session.user.id, signal),
    { timeoutMs: 0 },
  )
}

async function retryChatWithinCapacity(
  gen: typeof generationRuns.$inferSelect,
  userId: string,
  signal: AbortSignal,
) {
  const { credits: cur, planId } = await getAccountPlanAndCredits(userId)
  const resolved = await resolveInferenceModel({
    modelId: gen.modelId,
    prompt: '',
    credits: cur,
    planId,
  })
  const cost = resolved.cost
  if (cur < cost) throwZonaError('ERR-019')

  const [msg] = await db
    .select()
    .from(messages)
    .where(eq(messages.id, gen.messageId))
  if (!msg) throw new AppError('Message not found', 404, 'ERR-003')

  const newGenId = crypto.randomUUID()
  let retryMentionSources: ArtifactMentionSource[] = []
  if (gen.requestMessageId) {
    const mentionRows = await db
      .select({
        artifactId: messageArtifactMentions.artifactId,
        versionId: messageArtifactMentions.versionId,
        mode: messageArtifactMentions.mode,
      })
      .from(messageArtifactMentions)
      .where(eq(messageArtifactMentions.messageId, gen.requestMessageId))
      .orderBy(asc(messageArtifactMentions.position))

    if (mentionRows.length > 0) {
      const resolved = await resolveArtifactMentions({
        userId,
        conversationId: gen.conversationId,
        mentions: mentionRows,
      })
      retryMentionSources = await loadArtifactMentionSources(resolved)
    }
  }

  // Regenerate from the request: the failed answer and later turns stay out.
  const aiMessages: ModelMessage[] = (
    await buildModelHistory(gen.conversationId, undefined, gen.requestMessageId)
  ).filter((m) => !(m.role === 'assistant' && m.content === ''))
  if (retryMentionSources.length > 0) {
    const mentionContextMsg = buildMentionContext(retryMentionSources)
    if (aiMessages.length > 0) {
      aiMessages.splice(aiMessages.length - 1, 0, mentionContextMsg)
    } else {
      aiMessages.push(mentionContextMsg)
    }
  }

  const [newMsg] = await db
    .insert(messages)
    .values({
      conversationId: gen.conversationId,
      role: 'assistant',
      content: '',
    })
    .returning()
  await db.insert(generationRuns).values({
    id: newGenId,
    messageId: newMsg.id,
    requestMessageId: gen.requestMessageId,
    comparisonRunId: gen.comparisonRunId,
    conversationId: gen.conversationId,
    modelId: gen.modelId,
    routerModelId: gen.routerModelId,
    skillId: gen.skillId,
    status: 'streaming',
    startedAt: new Date(),
  })
  try {
    signal.throwIfAborted()
    await deductCredits({
      userId,
      generationRunId: newGenId,
      modelId: gen.modelId,
      amount: cost,
    })
  } catch (error) {
    await db.delete(generationRuns).where(eq(generationRuns.id, newGenId))
    await db.delete(messages).where(eq(messages.id, newMsg.id))
    throw error
  }
  const abortController = new AbortController()
  controllers.set(newGenId, abortController)
  const partialResponse = trackResponse(newGenId, newMsg.id)
  const generationSignal = AbortSignal.any([signal, abortController.signal])
  const startTime = Date.now()
  let firstTokenAt: number | null = null
  const idleDeadlineOptions = {
    idleTimeoutMs: env.GENERATION_TIMEOUT_MS,
    timeoutEvent: GENERATION_TIMEOUT_EVENT,
    onIdleTimeout: createIdleGenerationTimeoutHandler({
      genId: newGenId,
      userId,
      modelId: gen.modelId,
      amount: cost,
      abortController,
    }),
  }
  const generativeUiStrategy = await resolveGenerativeUiStrategy({
    modelId: gen.modelId,
    skillId: gen.skillId,
  })
  const useNativeTools = generativeUiStrategy === 'native-tools'
  let emitRetryArtifactEvent: ((event: ArtifactStreamEvent) => void) | null =
    null
  let activeRetrySend: ((payload: unknown) => void) | null = null
  let emittedRetryDelta = false
  const retryDocumentController = createRunDocumentController({
    userId,
    conversationId: gen.conversationId,
    messageId: newMsg.id,
    generationId: newGenId,
    modelId: gen.modelId,
    routerModelId: gen.routerModelId,
    signal: generationSignal,
    onEvent: (event) => emitRetryArtifactEvent?.(event),
  })
  const retryFenceRunner = useNativeTools
    ? null
    : createDocumentFenceRunner({
        controller: retryDocumentController,
        generationId: newGenId,
        modelId: gen.modelId,
        routerModelId: gen.routerModelId,
        signal: generationSignal,
        onEvent: (event) => emitRetryArtifactEvent?.(event),
        onText: (delta) => {
          if (!delta) return
          emittedRetryDelta = true
          activeRetrySend?.({ type: 'text-delta', delta })
        },
      })
  const retryCatalogContext = await loadArtifactCatalogContext({
    userId,
    conversationId: gen.conversationId,
  })
  const result = streamText({
    model: nineRouter(gen.routerModelId),
    system:
      buildSystemPrompt({
        skillId: gen.skillId ?? 'none',
        generativeUi: generativeUiStrategy,
        nativeDocuments: useNativeTools ? 'native-tools' : 'structured-text',
      }) + (retryCatalogContext ? `\n\n${retryCatalogContext}` : ''),
    messages: aiMessages,
    tools: useNativeTools
      ? {
          ...generativeUiTools,
          [GENERATE_DOCUMENT_TOOL_NAME]: retryDocumentController.buildTool(),
        }
      : undefined,
    stopWhen: useNativeTools ? isStepCount(4) : undefined,
    maxRetries: useNativeTools ? 0 : undefined,
    abortSignal: generationSignal,
    onAbort: () =>
      failChatGeneration({
        genId: newGenId,
        userId,
        modelId: gen.modelId,
        amount: cost,
        signal: generationSignal,
      }),
    onChunk: (event) => {
      if (firstTokenAt === null) {
        firstTokenAt = Date.now()
        logServerEvent('inference.first_byte', {
          generationId: newGenId,
          modelId: gen.modelId,
        })
      }
      partialResponse.add(event?.chunk)
    },
    onFinish: async ({ content, text, usage, reasoningText, finishReason }) => {
      if (retryFenceRunner) {
        retryFenceRunner.flush()
        await retryFenceRunner.waitForCompletion()
      }
      const latencyMs = Date.now() - startTime
      const ttft = firstTokenAt ? firstTokenAt - startTime : null
      const assembled = buildResponsePartsFromAiContent(content, text)
      const finalText = stripDocumentFenceFromText(assembled.text)
      const hasDocument = Boolean(retryDocumentController.committedArtifact)
      const hasFinalAnswer =
        (finishReason !== 'error' || hasDocument) &&
        (finalText.trim().length > 0 ||
          assembled.hasRenderableParts ||
          hasDocument)
      const u = usage as UsageLike
      if (hasFinalAnswer) {
        const completedRows = await db
          .update(generationRuns)
          .set({
            content: finalText,
            contentParts: assembled.parts.length > 0 ? assembled.parts : null,
            reasoningContent: reasoningText ?? null,
            promptTokens: u?.inputTokens ?? null,
            completionTokens: u?.outputTokens ?? null,
            totalTokens: u?.totalTokens ?? null,
            latencyMs,
            timeToFirstTokenMs: ttft,
            status: 'completed',
            completedAt: new Date(),
          })
          .where(
            and(
              eq(generationRuns.id, newGenId),
              eq(generationRuns.status, 'streaming'),
            ),
          )
          .returning({ id: generationRuns.id })
        if (completedRows.length === 0) {
          releaseRun(newGenId)
          return
        }
        await db
          .update(messages)
          .set({ content: finalText })
          .where(eq(messages.id, newMsg.id))
        if (usage) {
          await db.insert(usageRecords).values({
            userId,
            generationRunId: newGenId,
            modelId: gen.modelId,
            promptTokens: u.inputTokens ?? 0,
            completionTokens: u.outputTokens ?? 0,
            totalTokens: u.totalTokens ?? 0,
          })
        }
      } else {
        try {
          await settleUnansweredRun({
            genId: newGenId,
            userId,
            modelId: gen.modelId,
            amount: cost,
            error: EMPTY_ANSWER_ERROR,
            reasoningContent: reasoningText ?? null,
            latencyMs,
            timeToFirstTokenMs: ttft,
          })
        } catch {
          logServerFailure('inference.settlement_failed')
        }
      }
      releaseRun(newGenId)
    },
    onError: async ({ error }) => {
      logServerFailure('inference.retry_failed', {
        stage: 'provider',
        modelId: gen.modelId,
        generationId: newGenId,
        category: 'provider_failure',
        ...providerDiagnostics(error),
      })
      await failChatGeneration({
        genId: newGenId,
        userId,
        modelId: gen.modelId,
        amount: cost,
        signal: generationSignal,
      })
    },
  })
  if (!useNativeTools && !('fullStream' in result && result.fullStream)) {
    const anyResult = result as {
      toUIMessageStreamResponse?: (opts?: unknown) => Response
      stream?: ReadableStream
    }
    let response: Response
    if (typeof anyResult.toUIMessageStreamResponse === 'function') {
      response = anyResult.toUIMessageStreamResponse({
        headers: {
          'X-Generation-Id': newGenId,
          'X-Conversation-Id': gen.conversationId,
        },
      })
    } else {
      response = createTextStreamResponse({
        stream: toTextStream({
          stream: (result as { stream: ReadableStream }).stream,
        }),
        headers: { 'X-Generation-Id': newGenId },
      })
    }
    logServerEvent('inference.stream_started', {
      generationId: newGenId,
      modelId: gen.modelId,
    })
    const retryActivityResponse =
      response.body &&
      (response.headers.get('content-type') ?? '').includes('text/event-stream')
        ? new Response(transformSingleSseActivityStream(response.body), {
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
          })
        : response
    return hardenStreamingResponse(
      retryActivityResponse,
      { type: 'error', errorText: 'Model gagal merespons.' },
      idleDeadlineOptions,
    )
  }

  logServerEvent('inference.stream_started', {
    generationId: newGenId,
    modelId: gen.modelId,
  })
  return new Response(
    hardenSseBody({
      upstream: createGenerativeUiSseStream(result.fullStream, {
        heartbeatMs: 0,
        registerEmit: (send) => {
          activeRetrySend = send
          emitRetryArtifactEvent = send
        },
        hasArtifact: () => Boolean(retryDocumentController.committedArtifact),
        onTextDelta:
          !useNativeTools && retryFenceRunner
            ? (delta) => {
                retryFenceRunner.push(delta)
                const emitted = emittedRetryDelta
                emittedRetryDelta = false
                return emitted
              }
            : undefined,
        beforeTerminal:
          !useNativeTools && retryFenceRunner
            ? async () => {
                retryFenceRunner.flush()
                await retryFenceRunner.waitForCompletion()
              }
            : undefined,
      }),
      terminalEvent: {
        type: 'generation-error',
        error: 'Model gagal merespons.',
        code: 'ERR-001',
      },
      ...idleDeadlineOptions,
    }),
    {
      headers: streamingResponseHeaders(
        {
          'Content-Type': 'text/event-stream',
          'X-Generation-Id': newGenId,
          'X-Conversation-Id': gen.conversationId,
        },
        true,
      ),
    },
  )
}

export async function stopGenerationCore({
  generationId,
  request,
}: {
  generationId: string
  request: Request
}) {
  const session = await getAuthSession(request)
  const [gen] = await db
    .select()
    .from(generationRuns)
    .where(eq(generationRuns.id, generationId))
  if (!gen) throw new AppError('Not Found', 404, 'ERR-003')
  const [conv] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, gen.conversationId))
  if (!conv || conv.userId !== session.user.id)
    throw new AppError('Forbidden', 403, 'ERR-003')
  const ctrl = controllers.get(generationId)
  if (ctrl) {
    cancelledGenerations.add(generationId)
    ctrl.abort()
  }
  const usageRows = await db
    .select()
    .from(creditTransactions)
    .where(eq(creditTransactions.generationRunId, generationId))
  const alreadyRefunded = usageRows.some((row) => row.type === 'refund')
  if (alreadyRefunded) {
    releaseRun(generationId)
    return { ok: true as const }
  }
  const totalUsage = usageRows
    .filter((row) => row.type === 'usage')
    .reduce((sum, row) => sum + Math.abs(row.amount), 0)
  const won = await settleInterruptedRun({
    genId: generationId,
    status: 'cancelled',
    error: null,
  })
  if (won && totalUsage > 0) {
    await refundCredits({
      userId: session.user.id,
      generationRunId: generationId,
      modelId: gen.modelId,
      amount: totalUsage,
    })
  }
  releaseRun(generationId)
  return { ok: true as const }
}
