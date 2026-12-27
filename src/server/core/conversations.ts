/**
 * Server-only conversation helpers.
 * NEVER import from client code — pulls db/postgres into the browser bundle.
 */
import { and, asc, desc, eq, gt, ilike, inArray, lt, or } from 'drizzle-orm'
import { z } from 'zod'
import { getAuthSession } from '../../lib/auth/session'
import { db } from '../../lib/db'
import { attachments, conversations, generationRuns } from '../../lib/db/schema'
import { deleteObject } from '../../lib/r2/client'
import { AppError } from '../../lib/utils/errors'
import type {
  createConversationSchema,
  deleteConversationSchema,
  getConversationSchema,
  getConversationsSchema,
  setConversationModelSchema,
  setConversationModeSchema,
  updateConversationSchema,
} from '../../lib/utils/validation'

type Session = { user: { id: string } }
type ConversationCursor = { updatedAt: Date; id: string }
type ConversationDeletion = {
  conversationIds: string[]
  deletionStartedAt: Date
  userId: string
}

const cursorSchema = z.object({
  updatedAt: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value)),
  id: z.string().uuid(),
})

const ERROR_CODES_BY_STATUS: Record<number, string> = {
  400: 'ERR-001',
  403: 'ERR-003',
  404: 'ERR-003',
  409: 'ERR-003',
  500: 'ERR-016',
}

function httpError(status: number, message: string) {
  return new AppError(
    message,
    status,
    ERROR_CODES_BY_STATUS[status] ?? 'ERR-016',
  )
}

function encodeCursor(cursor: ConversationCursor) {
  return Buffer.from(
    JSON.stringify({
      updatedAt: cursor.updatedAt.toISOString(),
      id: cursor.id,
    }),
  ).toString('base64url')
}

function decodeCursor(cursor: string): ConversationCursor {
  try {
    return cursorSchema.parse(
      JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')),
    )
  } catch {
    throw httpError(400, 'Invalid cursor')
  }
}

async function sessionUserId(request: Request) {
  const session = (await getAuthSession(request)) as Session
  return session.user.id
}

async function ownedConversation(id: string, userId: string) {
  const [conversation] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, id))
  if (!conversation) throw httpError(404, 'Not Found')
  if (conversation.userId !== userId) throw httpError(403, 'Forbidden')
  return conversation
}

function nextDeletionStartedAt(
  conversationsToDelete: Array<{ deletionStartedAt: Date | null }>,
) {
  return new Date(
    Math.max(
      Date.now(),
      ...conversationsToDelete.map(
        ({ deletionStartedAt }) => (deletionStartedAt?.getTime() ?? 0) + 1,
      ),
    ),
  )
}

async function markConversationForDeletion(id: string, userId: string) {
  return db.transaction(async (tx): Promise<ConversationDeletion> => {
    const [conversation] = await tx
      .select({
        deletionStartedAt: conversations.deletionStartedAt,
        userId: conversations.userId,
      })
      .from(conversations)
      .where(eq(conversations.id, id))
      .for('update')
    if (!conversation) throw httpError(404, 'Not Found')
    if (conversation.userId !== userId) throw httpError(403, 'Forbidden')
    const deletionStartedAt = nextDeletionStartedAt([conversation])
    await tx
      .update(conversations)
      .set({ deletionStartedAt })
      .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
    return { conversationIds: [id], deletionStartedAt, userId }
  })
}

async function markAllConversationsForDeletion(userId: string) {
  return db.transaction(async (tx): Promise<ConversationDeletion> => {
    const ownedConversations = await tx
      .select({
        deletionStartedAt: conversations.deletionStartedAt,
        id: conversations.id,
      })
      .from(conversations)
      .where(eq(conversations.userId, userId))
      .orderBy(asc(conversations.id))
      .for('update')
    const conversationIds = ownedConversations.map(({ id }) => id)
    const deletionStartedAt = nextDeletionStartedAt(ownedConversations)
    if (conversationIds.length > 0) {
      await tx
        .update(conversations)
        .set({ deletionStartedAt })
        .where(
          and(
            eq(conversations.userId, userId),
            inArray(conversations.id, conversationIds),
          ),
        )
    }
    return { conversationIds, deletionStartedAt, userId }
  })
}

async function deleteConversationObjects({
  conversationIds,
  deletionStartedAt,
  userId,
}: ConversationDeletion) {
  if (conversationIds.length === 0) return

  const locators = await db
    .select({ bucket: attachments.r2Bucket, key: attachments.r2Key })
    .from(attachments)
    .where(
      and(
        eq(attachments.userId, userId),
        inArray(attachments.conversationId, conversationIds),
      ),
    )
    .orderBy(asc(attachments.conversationId), asc(attachments.id))

  try {
    for (const locator of locators) await deleteObject(locator)
  } catch {
    throw httpError(500, 'Conversation deletion failed')
  }

  await db.transaction(async (tx) => {
    const markedConversations = await tx
      .select({ deletionStartedAt: conversations.deletionStartedAt })
      .from(conversations)
      .where(
        and(
          eq(conversations.userId, userId),
          inArray(conversations.id, conversationIds),
        ),
      )
      .for('update')
    const markerMatches = markedConversations.every(
      (conversation) =>
        conversation.deletionStartedAt?.getTime() ===
        deletionStartedAt.getTime(),
    )
    if (
      markedConversations.length !== conversationIds.length ||
      !markerMatches
    ) {
      throw httpError(409, 'Conversation changed during deletion')
    }
    const [activeStorageWrite] = await tx
      .select({ id: attachments.id })
      .from(attachments)
      .where(
        and(
          eq(attachments.userId, userId),
          inArray(attachments.conversationId, conversationIds),
          inArray(attachments.processingStatus, ['writing', 'compensating']),
        ),
      )
      .limit(1)
    if (activeStorageWrite) {
      throw httpError(409, 'Conversation changed during deletion')
    }
    const deleted = await tx
      .delete(conversations)
      .where(
        and(
          eq(conversations.userId, userId),
          inArray(conversations.id, conversationIds),
          eq(conversations.deletionStartedAt, deletionStartedAt),
        ),
      )
      .returning({ id: conversations.id })
    if (deleted.length !== conversationIds.length) {
      throw httpError(409, 'Conversation changed during deletion')
    }
  })
}

export async function getConversationsCore({
  data,
  request,
}: {
  data: z.infer<typeof getConversationsSchema>
  request: Request
}) {
  const userId = await sessionUserId(request)
  const cursor = data.cursor ? decodeCursor(data.cursor) : undefined
  const search = data.search?.trim()
  const rows = await db
    .select()
    .from(conversations)
    .where(
      and(
        eq(conversations.userId, userId),
        search ? ilike(conversations.title, `%${search}%`) : undefined,
        cursor
          ? or(
              lt(conversations.updatedAt, cursor.updatedAt),
              and(
                eq(conversations.updatedAt, cursor.updatedAt),
                gt(conversations.id, cursor.id),
              ),
            )
          : undefined,
      ),
    )
    .orderBy(desc(conversations.updatedAt), asc(conversations.id))
    .limit(data.limit + 1)

  const hasMore = rows.length > data.limit
  const page = rows.slice(0, data.limit)
  const last = page.at(-1)

  const pageIds = page.map((c) => c.id)
  const modelsByConv = new Map<string, string[]>()

  if (pageIds.length > 0) {
    const runs = await db
      .select({
        conversationId: generationRuns.conversationId,
        modelId: generationRuns.modelId,
      })
      .from(generationRuns)
      .where(inArray(generationRuns.conversationId, pageIds))
      .orderBy(asc(generationRuns.createdAt))

    for (const run of runs) {
      if (!run.modelId) continue
      const existing = modelsByConv.get(run.conversationId) ?? []
      if (!existing.includes(run.modelId)) {
        existing.push(run.modelId)
        modelsByConv.set(run.conversationId, existing)
      }
    }
  }

  const conversationsWithModels = page.map((conversation) => {
    const fromRuns = modelsByConv.get(conversation.id)
    const modelIds =
      fromRuns && fromRuns.length > 0
        ? fromRuns
        : conversation.modelId
          ? [conversation.modelId]
          : []
    return {
      ...conversation,
      modelIds,
    }
  })

  return {
    conversations: conversationsWithModels,
    nextCursor:
      hasMore && last?.updatedAt
        ? encodeCursor({ updatedAt: last.updatedAt, id: last.id })
        : undefined,
  }
}

export async function getConversationCore({
  data,
  request,
}: {
  data: z.infer<typeof getConversationSchema>
  request: Request
}) {
  return ownedConversation(data.id, await sessionUserId(request))
}

export async function createConversationCore({
  data,
  request,
}: {
  data: z.infer<typeof createConversationSchema>
  request: Request
}) {
  const [conversation] = await db
    .insert(conversations)
    .values({
      userId: await sessionUserId(request),
      title: data.title?.trim() || 'New Chat',
      mode: data.mode,
      modelId: data.modelId ?? null,
    })
    .returning()
  return conversation
}

export async function updateConversationCore({
  data,
  request,
}: {
  data: z.infer<typeof updateConversationSchema>
  request: Request
}) {
  const userId = await sessionUserId(request)
  await ownedConversation(data.id, userId)
  const [updated] = await db
    .update(conversations)
    .set({ title: data.title, updatedAt: new Date() })
    .where(and(eq(conversations.id, data.id), eq(conversations.userId, userId)))
    .returning()
  return updated
}

export async function setConversationModelCore({
  data,
  request,
}: {
  data: z.infer<typeof setConversationModelSchema>
  request: Request
}) {
  const userId = await sessionUserId(request)
  await ownedConversation(data.id, userId)
  const [updated] = await db
    .update(conversations)
    .set({ modelId: data.modelId })
    .where(and(eq(conversations.id, data.id), eq(conversations.userId, userId)))
    .returning()
  return updated
}

export async function setConversationModeCore({
  data,
  request,
}: {
  data: z.infer<typeof setConversationModeSchema>
  request: Request
}) {
  const userId = await sessionUserId(request)
  await ownedConversation(data.id, userId)
  const [updated] = await db
    .update(conversations)
    .set({ mode: data.mode, updatedAt: new Date() })
    .where(and(eq(conversations.id, data.id), eq(conversations.userId, userId)))
    .returning()
  return updated
}

export async function deleteConversationCore({
  data,
  request,
}: {
  data: z.infer<typeof deleteConversationSchema>
  request: Request
}) {
  const userId = await sessionUserId(request)
  const deletion = await markConversationForDeletion(data.id, userId)
  await deleteConversationObjects(deletion)
  return { success: true as const }
}

export async function deleteAllConversationsCore({
  request,
}: {
  request: Request
}) {
  const userId = await sessionUserId(request)
  const deletion = await markAllConversationsForDeletion(userId)
  await deleteConversationObjects(deletion)
  return { success: true as const }
}
