import { and, eq, sql } from 'drizzle-orm'
import { checkUserNotBanned } from '../../lib/auth/admin-guard'
import { getAuthSession } from '../../lib/auth/session'
import type {
  ResponseRatingInput,
  ResponseRatingState,
} from '../../lib/chat/response-rating'
import { isArtifactSkill } from '../../lib/chat/skills'
import { db } from '../../lib/db/index'
import {
  conversations,
  generationFeedback,
  generationRuns,
} from '../../lib/db/schema'
import { AppError } from '../../lib/utils/errors'

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/response-rating.ts is server-only')
}

export async function setResponseRatingCore(params: {
  request: Request
  data: ResponseRatingInput
}): Promise<ResponseRatingState & { generationRunId: string }> {
  const session = await getAuthSession(params.request)
  checkUserNotBanned(session.user)
  const userId = session.user.id
  const { generationRunId, rating } = params.data

  const [target] = await db
    .select({
      ownerId: conversations.userId,
      status: generationRuns.status,
      skillId: generationRuns.skillId,
      hasVisibleText: sql<boolean>`coalesce(${generationRuns.content} ~ '\\S', false)`,
    })
    .from(generationRuns)
    .innerJoin(
      conversations,
      eq(conversations.id, generationRuns.conversationId),
    )
    .where(eq(generationRuns.id, generationRunId))
    .limit(1)

  if (!target) throw new AppError('Respons tidak ditemukan.', 404, 'ERR-003')
  if (target.ownerId !== userId) throw new AppError('Forbidden', 403)

  if (rating === null) {
    await db
      .delete(generationFeedback)
      .where(
        and(
          eq(generationFeedback.userId, userId),
          eq(generationFeedback.generationRunId, generationRunId),
        ),
      )
    return { generationRunId, rating: null, reason: null }
  }

  const isRatable =
    target.status === 'completed' &&
    target.hasVisibleText &&
    !isArtifactSkill(target.skillId ?? 'none')
  if (!isRatable) {
    throw new AppError('Respons ini belum dapat dinilai.', 409)
  }

  const reason = rating === 'dislike' ? (params.data.reason ?? null) : null
  const now = new Date()
  const [saved] = await db
    .insert(generationFeedback)
    .values({
      userId,
      generationRunId,
      rating,
      reason,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [generationFeedback.userId, generationFeedback.generationRunId],
      set: { rating, reason, updatedAt: now },
    })
    .returning({
      rating: generationFeedback.rating,
      reason: generationFeedback.reason,
    })
  if (!saved) throw new AppError('Penilaian gagal disimpan.', 500)

  return { generationRunId, rating: saved.rating, reason: saved.reason }
}
