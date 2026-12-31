import type {
  ChatMessage,
  ChatMessageArtifactGeneration,
} from '../../components/chat/MessageList'
import {
  type ArtifactDescriptor,
  isNativeDocumentKind,
} from '../artifacts/contracts'
import type { SafeArtifactMention } from '../artifacts/mentions'
import type {
  DislikeReason,
  ResponseRating,
  ResponseRatingState,
} from '../chat/response-rating'
import { artifactKindForSkill } from '../chat/skills'
import {
  hasResponseOutput,
  normalizeResponseParts,
} from '../generative-ui/parts'
import {
  type NormalizedWebSource,
  normalizeWebSources,
} from '../search/sources'

type PersistedWebSource = {
  id?: string | null
  url: string
  title: string | null
  snippet: string | null
  position: number
  score?: number | null
  faviconUrl?: string | null
  publishedDate?: string | null
}

function hydrateWebSources(
  rows: PersistedWebSource[] | undefined,
): NormalizedWebSource[] | undefined {
  if (!rows || rows.length === 0) return undefined
  const normalized = normalizeWebSources(rows, { preservePositions: true })
  return normalized.length > 0 ? normalized : undefined
}

type PersistedMessage = {
  id: string
  role: string
  content: string
  artifactMentions?: SafeArtifactMention[]
  attachments?: Array<{
    id: string
    fileName: string
    fileSize: number
    mimeType: string
    processingStatus?: string
  }>
  generationRuns: Array<{
    id: string
    modelId: string
    routerModelId: string
    skillId?: string | null
    status: string
    content?: string | null
    contentParts?: unknown
    reasoningContent?: string | null
    comparisonRunId?: string | null
    comparisonModelIds?: string[] | null
    messageId?: string
    sourceArtifactId?: string | null
    sourceVersionId?: string | null
    promptTokens?: number | null
    completionTokens?: number | null
    totalTokens?: number | null
    latencyMs?: number | null
    timeToFirstTokenMs?: number | null
    error?: unknown
    rating?: ResponseRating | null
    ratingReason?: DislikeReason | null
    artifact?: ArtifactDescriptor
    webSources?: PersistedWebSource[]
  }>
}

function toResponseRatingState(run: {
  rating?: ResponseRating | null
  ratingReason?: DislikeReason | null
}): ResponseRatingState | undefined {
  if (!run.rating) return undefined
  return { rating: run.rating, reason: run.ratingReason ?? null }
}

export function hydrateMessages(messages: PersistedMessage[]): ChatMessage[] {
  const result: ChatMessage[] = []
  const comparisonMessages = new Map<string, PersistedMessage[]>()
  for (const message of messages) {
    const comparisonId = message.generationRuns[0]?.comparisonRunId
    if (message.role !== 'assistant' || !comparisonId) continue
    const group = comparisonMessages.get(comparisonId) ?? []
    group.push(message)
    comparisonMessages.set(comparisonId, group)
  }
  const hydratedComparisons = new Set<string>()
  let i = 0

  while (i < messages.length) {
    const message = messages[i]

    if (message.role !== 'assistant') {
      const run = message.generationRuns[0]
      const hydratedSources = hydrateWebSources(run?.webSources)
      result.push({
        id: message.id,
        role: message.role as ChatMessage['role'],
        content: message.content,
        ...(message.artifactMentions?.length
          ? { artifactMentions: message.artifactMentions }
          : {}),
        ...(run
          ? {
              modelId: run.modelId,
              routerModelId: run.routerModelId,
              ...(hydratedSources ? { webSources: hydratedSources } : {}),
            }
          : {}),
      })
      i++
      continue
    }

    const run = message.generationRuns[0]
    const compRunId = run?.comparisonRunId
    const markdownAttachment = message.attachments?.find(
      (a) => a.mimeType === 'text/markdown' || a.fileName.endsWith('.md'),
    )
    const allArtifactRuns = message.generationRuns.filter(
      (candidate) =>
        Boolean(candidate.artifact) ||
        artifactKindForSkill(candidate.skillId ?? 'none') !== null,
    )
    const hasNativeDocArtifact = allArtifactRuns.some(
      (candidate) =>
        candidate.artifact && isNativeDocumentKind(candidate.artifact.kind),
    )
    const artifactRuns = allArtifactRuns.filter(
      (candidate, index) =>
        candidate.status !== 'failed' ||
        !allArtifactRuns
          .slice(index + 1)
          .some(
            (next) =>
              next.modelId === candidate.modelId &&
              next.skillId === candidate.skillId &&
              (next.sourceArtifactId ?? null) ===
                (candidate.sourceArtifactId ?? null),
          ),
    )
    if (!compRunId && artifactRuns.length > 0 && !hasNativeDocArtifact) {
      const artifactGenerations = artifactRuns.flatMap((candidate) => {
        const kind =
          candidate.artifact?.kind ??
          artifactKindForSkill(candidate.skillId ?? 'none')
        if (!kind) return []
        const phase: ChatMessageArtifactGeneration['phase'] =
          candidate.status === 'completed' ||
          candidate.status === 'failed' ||
          candidate.status === 'cancelled'
            ? candidate.status
            : candidate.status === 'streaming'
              ? 'generating'
              : 'preparing'
        const errorMessage =
          typeof candidate.error === 'object' &&
          candidate.error !== null &&
          'message' in candidate.error &&
          typeof candidate.error.message === 'string'
            ? candidate.error.message
            : undefined
        const legacyArtifact =
          !candidate.artifact && artifactRuns.length === 1 && markdownAttachment
            ? {
                kind,
                attachmentId: markdownAttachment.id,
                fileName: markdownAttachment.fileName,
                fileSize: markdownAttachment.fileSize,
                mimeType: markdownAttachment.mimeType,
              }
            : undefined
        return [
          {
            id: candidate.id,
            kind,
            phase,
            ...(candidate.sourceArtifactId
              ? { sourceArtifactId: candidate.sourceArtifactId }
              : {}),
            ...(errorMessage ? { errorMessage } : {}),
            ...(candidate.artifact || legacyArtifact
              ? { artifact: candidate.artifact ?? legacyArtifact }
              : {}),
          },
        ]
      })
      result.push({
        id: message.id,
        role: 'assistant',
        content: message.content,
        ...(run
          ? {
              modelId: run.modelId,
              routerModelId: run.routerModelId,
            }
          : {}),
        ...(artifactRuns.length === 1
          ? { generationRunId: artifactRuns[0].id }
          : {}),
        artifactGenerations,
        streaming: artifactRuns.some(
          (candidate) => candidate.status === 'streaming',
        ),
      })
      i++
      continue
    }
    const artifactKind = artifactKindForSkill(run?.skillId ?? 'none')
    const hasAttachmentArtifact =
      Boolean(markdownAttachment) && artifactKind !== null
    const safeArtifact = run?.status === 'completed' ? run?.artifact : undefined
    const hasSafeArtifact = Boolean(safeArtifact)
    const hasArtifact = hasSafeArtifact || hasAttachmentArtifact

    if (!compRunId) {
      const responseRating = run ? toResponseRatingState(run) : undefined
      const contentParts =
        normalizeResponseParts(run?.contentParts) ?? undefined
      const hydratedSources = hydrateWebSources(run?.webSources)
      // A failed or stopped run keeps its partial answer on the run as well.
      const interrupted =
        run?.status === 'failed' || run?.status === 'cancelled'
      const rawContent =
        message.content ||
        (interrupted && artifactKind === null ? (run?.content ?? '') : '')
      const hasContent = hasResponseOutput({
        content: rawContent,
        contentParts,
      })
      const isFailed =
        run?.status === 'failed' ||
        (!hasContent && !hasArtifact && run?.status === 'completed')

      result.push({
        id: message.id,
        role: 'assistant',
        content: isFailed && !hasContent ? '' : rawContent,
        ...(run
          ? {
              modelId: run.modelId,
              routerModelId: run.routerModelId,
              ...(hydratedSources ? { webSources: hydratedSources } : {}),
              ...(contentParts ? { contentParts } : {}),
              ...(run.status === 'streaming' ? { streaming: true } : {}),
            }
          : {}),
        ...(run?.id ? { generationRunId: run.id } : {}),
        ...(run?.status === 'cancelled' ? { cancelled: true } : {}),
        ...(responseRating ? { responseRating } : {}),
        ...(isFailed && !hasArtifact
          ? {
              errorCode:
                typeof run?.error === 'object' &&
                run?.error &&
                'code' in run.error
                  ? String((run.error as { code: unknown }).code)
                  : 'ERR-001',
              errorMessage:
                typeof run?.error === 'object' &&
                run?.error &&
                'message' in run.error
                  ? String((run.error as { message: unknown }).message)
                  : 'Model tidak menghasilkan jawaban akhir. Coba lagi.',
            }
          : {}),
        ...(hasSafeArtifact && safeArtifact
          ? {
              artifactStatus: 'completed' as const,
              artifactKind: safeArtifact.kind,
              artifact: safeArtifact,
            }
          : hasAttachmentArtifact && markdownAttachment && artifactKind
            ? {
                artifactStatus: 'completed' as const,
                artifactKind,
                artifact: {
                  kind: artifactKind,
                  attachmentId: markdownAttachment.id,
                  fileName: markdownAttachment.fileName,
                  fileSize: markdownAttachment.fileSize,
                  mimeType: markdownAttachment.mimeType,
                },
              }
            : {}),
      })
      i++
      continue
    }

    i++
    if (hydratedComparisons.has(compRunId)) continue
    hydratedComparisons.add(compRunId)
    const group = comparisonMessages.get(compRunId) ?? []
    const modelIds = run.comparisonModelIds ?? []
    const positions = new Map(
      modelIds.map((modelId, index) => [modelId, index]),
    )
    const compareGenerations: NonNullable<ChatMessage['compareGenerations']> =
      []
    for (const m of group) {
      const r = m.generationRuns[0]

      const runArtifact = r?.status === 'completed' ? r.artifact : undefined
      const hasRunArtifact = Boolean(runArtifact)
      const rawContent = hasRunArtifact
        ? (m.content ?? '')
        : (r.content ?? m.content ?? '')
      const contentParts = normalizeResponseParts(r.contentParts) ?? undefined
      const hasContent = hasResponseOutput({
        content: rawContent,
        contentParts,
      })
      const isFailed =
        r.status === 'failed' ||
        (!hasContent && !hasRunArtifact && r.status === 'completed')
      const finalStatus = isFailed ? 'failed' : r.status
      const finalError =
        isFailed && !r.error
          ? {
              message: 'Model tidak menghasilkan jawaban akhir. Coba lagi.',
              code: 'ERR-001',
            }
          : r.error

      const responseRating = toResponseRatingState(r)
      const hydratedSources = hydrateWebSources(r.webSources)
      compareGenerations.push({
        id: r.id,
        serverGenerationId: r.id,
        modelId: r.modelId,
        status: finalStatus,
        content: isFailed && !hasContent ? '' : rawContent,
        ...(contentParts ? { contentParts } : {}),
        reasoningContent: r.reasoningContent,
        promptTokens: r.promptTokens,
        completionTokens: r.completionTokens,
        totalTokens: r.totalTokens,
        latencyMs: r.latencyMs,
        timeToFirstTokenMs: r.timeToFirstTokenMs,
        comparisonRunId: r.comparisonRunId,
        messageId: m.id,
        error: finalError,
        ...(hydratedSources ? { webSources: hydratedSources } : {}),
        ...(hasRunArtifact && runArtifact ? { artifact: runArtifact } : {}),
        ...(r?.skillId && artifactKindForSkill(r.skillId)
          ? {
              artifactKind: artifactKindForSkill(r.skillId) ?? undefined,
              artifactPhase:
                r.status === 'completed' ||
                r.status === 'failed' ||
                r.status === 'cancelled'
                  ? r.status
                  : 'generating',
              artifactErrorMessage:
                typeof r.error === 'object' &&
                r.error !== null &&
                'message' in r.error &&
                typeof r.error.message === 'string'
                  ? r.error.message
                  : undefined,
            }
          : {}),
        ...(responseRating ? { responseRating } : {}),
      })
    }

    // The server timeline is the deterministic fallback and orders retries within each model.
    compareGenerations.sort(
      (a, b) =>
        (positions.get(a.modelId) ?? modelIds.length) -
        (positions.get(b.modelId) ?? modelIds.length),
    )
    result.push({
      id: message.id,
      comparisonRunId: compRunId,
      role: 'assistant',
      content: '',
      streaming: compareGenerations.some((generation) =>
        ['queued', 'preparing', 'streaming', 'generating'].includes(
          generation.status,
        ),
      ),
      compareGenerations,
    })
  }

  return result
}
