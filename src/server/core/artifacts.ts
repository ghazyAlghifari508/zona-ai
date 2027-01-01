import type { ModelMessage } from 'ai'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { reserveGenerationBatchCredits } from '../../lib/ai/credits'
import { withInferenceCapacity } from '../../lib/ai/inference-capacity'
import {
  isDesignCanvasKind,
  isNativeDocumentKind,
} from '../../lib/artifacts/contracts'
import { checkUserNotBanned } from '../../lib/auth/admin-guard'
import { getAuthSession } from '../../lib/auth/session'
import { assertSkillAvailable } from '../../lib/chat/skill-availability'
import { artifactKindForSkill } from '../../lib/chat/skills'
import { db } from '../../lib/db/index'
import { conversations, generationRuns, messages } from '../../lib/db/schema'
import { createDesignRevisionProfile } from '../../lib/design/revision-profile.server'
import { enforceRateLimit } from '../../lib/security/rate-limit'
import {
  RATE_LIMIT_CHAT_PER_MINUTE,
  RATE_LIMIT_WINDOW_MS,
} from '../../lib/utils/constants'
import { AppError, throwZonaError } from '../../lib/utils/errors'
import { logServerFailure } from '../../lib/utils/server-log'
import type { ArtifactInput } from '../../lib/utils/validation'
import {
  executeArtifactGeneration,
  finalizeTerminalRun,
  generateArtifactsCore,
} from './artifact-generation'
import { ARTIFACT_PROFILES } from './artifact-profiles'
import {
  getOwnedArtifact,
  getOwnedArtifactVersion,
} from './artifact-repository'
import { readArtifactVersionContentCore } from './artifact-workspace'
import { getAccountPlanAndCredits } from './entitlement'
import { buildModelHistory } from './history'
import { resolveInferenceModel } from './inference-model'

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/artifacts.ts is server-only')
}

export { finalizeTerminalRun }

export async function runFinalizeWithCompensation({
  writeR2,
  commitDb,
  deleteR2,
}: {
  writeR2: () => Promise<void>
  commitDb: () => Promise<void>
  deleteR2: () => Promise<void>
}): Promise<void> {
  await writeR2()
  try {
    await commitDb()
  } catch (dbError) {
    try {
      await deleteR2()
    } catch {
      logServerFailure('artifact.storage_cleanup_failed')
    }
    throw dbError
  }
}

export async function generateArtifactCore({
  data,
  request,
}: {
  data: ArtifactInput
  request: Request
}): Promise<Response> {
  return generateArtifactsCore({
    data: {
      conversationId: data.conversationId,
      modelId: data.modelId,
      content: data.content,
      operation: { type: 'create', skillId: data.skillId, context: [] },
      attachmentIds: data.attachmentIds,
      enableWebSearch: data.enableWebSearch,
    },
    request,
  })
}

async function loadCreateInstruction(
  conversationId: string,
  requestMessageId: string | null,
): Promise<{ instruction: string; requestId: string | null }> {
  if (requestMessageId) {
    const [requestMsg] = await db
      .select()
      .from(messages)
      .where(
        and(
          eq(messages.id, requestMessageId),
          eq(messages.conversationId, conversationId),
        ),
      )
    if (requestMsg) {
      return { instruction: requestMsg.content, requestId: requestMsg.id }
    }
  }
  const [recentUser] = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversationId),
        eq(messages.role, 'user'),
      ),
    )
    .orderBy(desc(messages.createdAt))
    .limit(1)
  return {
    instruction: recentUser?.content ?? '',
    requestId: recentUser?.id ?? null,
  }
}

export async function retryArtifactGenerationCore({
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
  const userId = session.user.id
  const [gen] = await db
    .select()
    .from(generationRuns)
    .where(eq(generationRuns.id, generationId))
  if (!gen) throw new AppError('Not Found', 404, 'ERR-003')
  const [conv] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, gen.conversationId))
  if (!conv || conv.userId !== userId)
    throw new AppError('Forbidden', 403, 'ERR-003')
  if (gen.status !== 'failed')
    throw new AppError('Only failed generations can be retried', 400, 'ERR-003')
  assertSkillAvailable(gen.skillId ?? 'none')
  const kind = artifactKindForSkill(gen.skillId ?? 'none')
  if (!kind || isNativeDocumentKind(kind))
    throw new AppError('Skill artifact tidak didukung.', 400, 'ERR-003')
  const profile = ARTIFACT_PROFILES[kind]
  return withInferenceCapacity(request, 1, (signal) =>
    retryArtifactWithinCapacity(gen, userId, profile, signal),
  )
}

async function retryArtifactWithinCapacity(
  gen: typeof generationRuns.$inferSelect,
  userId: string,
  profile: (typeof ARTIFACT_PROFILES)[keyof typeof ARTIFACT_PROFILES],
  signal: AbortSignal,
) {
  const { instruction, requestId } = await loadCreateInstruction(
    gen.conversationId,
    gen.requestMessageId,
  )

  const { credits: cur, planId } = await getAccountPlanAndCredits(userId)
  const resolved = await resolveInferenceModel({
    modelId: gen.modelId,
    prompt: instruction,
    credits: cur,
    planId,
  })
  const routerModelId = resolved.routerModelId
  const cost = resolved.cost
  if (cur < cost) throwZonaError('ERR-019')

  const isRevision = Boolean(gen.sourceArtifactId && gen.sourceVersionId)
  let revisionSource:
    | {
        artifactId: string
        sourceArtifactId: string
        sourceVersionId: string
        expectedCurrentVersionId: string
        sourceMarkdown: string
      }
    | undefined
  let systemPrompt: string
  if (isRevision) {
    const sourceArtifactId = gen.sourceArtifactId as string
    const sourceVersionId = gen.sourceVersionId as string
    const owned = await getOwnedArtifactVersion({
      userId,
      artifactId: sourceArtifactId,
      versionId: sourceVersionId,
    })
    if (owned.conversationId !== gen.conversationId) {
      throw new AppError('Forbidden', 403, 'ERR-003')
    }
    const detail = await getOwnedArtifact({
      userId,
      artifactId: sourceArtifactId,
    })
    if (detail.currentVersionId !== sourceVersionId) {
      throw new AppError(
        'Artifact changed during generation. Review the latest version and retry.',
        409,
        'ERR-003',
      )
    }
    const { bytes } = await readArtifactVersionContentCore({
      userId,
      artifactId: sourceArtifactId,
      versionId: sourceVersionId,
    })
    const sourceMarkdown = Buffer.from(bytes).toString('utf8')
    revisionSource = {
      artifactId: sourceArtifactId,
      sourceArtifactId,
      sourceVersionId,
      expectedCurrentVersionId: detail.currentVersionId,
      sourceMarkdown,
    }
    if (isDesignCanvasKind(profile.kind)) {
      profile = createDesignRevisionProfile({
        sourceMarkdown: revisionSource.sourceMarkdown,
        instruction,
        frameId: gen.designFrameId ?? undefined,
        artifactId: sourceArtifactId,
        versionId: sourceVersionId,
        layoutState: detail.layoutState,
      })
    }
    systemPrompt = profile.buildRevisionSystemPrompt({
      instruction,
      sourceMarkdown,
      ragSuffix: '',
    })
  } else {
    systemPrompt = profile.buildSystemPrompt({
      userContent: instruction,
      ragSuffix: '',
    })
  }

  const aiMessages: ModelMessage[] = (
    await buildModelHistory(gen.conversationId)
  ).filter((m) => !(m.role === 'assistant' && m.content === ''))

  const preflight = await db.transaction(async (tx) => {
    await tx
      .select({ id: messages.id })
      .from(messages)
      .where(eq(messages.id, gen.messageId))
      .for('update')
    const [latest] = await tx
      .select({ id: generationRuns.id })
      .from(generationRuns)
      .where(
        and(
          gen.comparisonRunId
            ? eq(generationRuns.comparisonRunId, gen.comparisonRunId)
            : eq(generationRuns.messageId, gen.messageId),
          eq(generationRuns.modelId, gen.modelId),
          gen.sourceArtifactId
            ? eq(generationRuns.sourceArtifactId, gen.sourceArtifactId)
            : isNull(generationRuns.sourceArtifactId),
        ),
      )
      .orderBy(desc(generationRuns.createdAt), desc(generationRuns.id))
      .limit(1)
    if (latest?.id !== gen.id)
      throw new AppError('Generation already retried', 409, 'ERR-003')
    let messageId = gen.messageId
    if (gen.comparisonRunId) {
      const [newMsg] = await tx
        .insert(messages)
        .values({
          conversationId: gen.conversationId,
          role: 'assistant',
          content: '',
        })
        .returning({ id: messages.id })
      messageId = newMsg.id
    }
    const newGenId = crypto.randomUUID()
    await tx.insert(generationRuns).values({
      id: newGenId,
      messageId,
      requestMessageId: requestId,
      comparisonRunId: gen.comparisonRunId,
      conversationId: gen.conversationId,
      modelId: gen.modelId,
      routerModelId,
      skillId: gen.skillId,
      status: 'streaming',
      startedAt: new Date(),
      sourceArtifactId: revisionSource?.sourceArtifactId ?? null,
      sourceVersionId: revisionSource?.sourceVersionId ?? null,
      designFrameId: gen.designFrameId,
    })
    signal.throwIfAborted()
    await reserveGenerationBatchCredits(tx, {
      userId,
      reservations: [
        { generationRunId: newGenId, modelId: gen.modelId, amount: cost },
      ],
    })
    return { messageId, newGenId }
  })

  return executeArtifactGeneration({
    signal,
    profile,
    operation: isRevision
      ? gen.comparisonRunId
        ? 'fork'
        : 'revise'
      : 'create',
    userId,
    convId: gen.conversationId,
    assistantMsgId: preflight.messageId,
    ...(gen.comparisonRunId ? { comparisonRunId: gen.comparisonRunId } : {}),
    genId: preflight.newGenId,
    modelId: gen.modelId,
    routerModelId,
    cost,
    userContent: instruction,
    aiMessages,
    systemPrompt,
    startTime: Date.now(),
    fanOut: 1,
    revisionCount: isRevision ? 1 : 0,
    contextCount: 0,
    mentionCount: 0,
    ...(revisionSource
      ? {
          artifactId: revisionSource.artifactId,
          sourceArtifactId: revisionSource.sourceArtifactId,
          sourceVersionId: revisionSource.sourceVersionId,
          expectedCurrentVersionId: revisionSource.expectedCurrentVersionId,
        }
      : {}),
  })
}
