import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import {
  ALL_ARTIFACT_MIME_TYPES,
  DESIGN_CANVAS_MIME_TYPE,
} from '../../lib/artifacts/contracts'
import { checkUserNotBanned } from '../../lib/auth/admin-guard'
import { getAuthSession } from '../../lib/auth/session'
import { db } from '../../lib/db/index'
import {
  artifactVersions,
  attachments,
  conversations,
} from '../../lib/db/schema'
import { env } from '../../lib/env.server'
import { deleteObject, getObject, putObject } from '../../lib/r2/client'
import { enforceRateLimit } from '../../lib/security/rate-limit'
import { readBoundedFormData } from '../../lib/security/request-body'
import {
  MAX_FILE_SIZE_BYTES,
  RATE_LIMIT_UPLOAD_PER_MINUTE,
  RATE_LIMIT_WINDOW_MS,
} from '../../lib/utils/constants'
import { AppError } from '../../lib/utils/errors'
import {
  sanitizeFilename,
  validateMagicBytes,
  validateMime,
  validateSize,
} from '../../lib/utils/file-validation'
import { logServerFailure } from '../../lib/utils/server-log'

function httpError(status: number, message: string, code?: string): AppError {
  return new AppError(message, status, code ?? 'ERR-000')
}

async function compensateReservedUpload({
  attachmentId,
  conversationId,
  locator,
  rejection,
  userId,
}: {
  attachmentId: string
  conversationId: string
  locator: { bucket: string; key: string }
  rejection: AppError
  userId: string
}): Promise<never> {
  await db.transaction(async (tx) => {
    const [conversation] = await tx
      .select({ deletionStartedAt: conversations.deletionStartedAt })
      .from(conversations)
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.userId, userId),
        ),
      )
      .for('update')
    if (conversation?.deletionStartedAt) {
      await tx
        .update(conversations)
        .set({
          deletionStartedAt: new Date(
            conversation.deletionStartedAt.getTime() + 1,
          ),
        })
        .where(
          and(
            eq(conversations.id, conversationId),
            eq(conversations.userId, userId),
          ),
        )
    }
    await tx
      .update(attachments)
      .set({ processingStatus: 'compensating' })
      .where(
        and(
          eq(attachments.id, attachmentId),
          eq(attachments.conversationId, conversationId),
          eq(attachments.userId, userId),
        ),
      )
  })
  try {
    await deleteObject(locator)
  } catch {
    await db
      .update(attachments)
      .set({ processingStatus: 'cleanup_failed' })
      .where(
        and(
          eq(attachments.id, attachmentId),
          eq(attachments.conversationId, conversationId),
          eq(attachments.userId, userId),
        ),
      )
    throw httpError(500, 'File upload cleanup failed. Please try again.')
  }
  await db
    .delete(attachments)
    .where(
      and(
        eq(attachments.id, attachmentId),
        eq(attachments.conversationId, conversationId),
        eq(attachments.userId, userId),
      ),
    )
  throw rejection
}

export async function uploadFileCore({ request }: { request: Request }) {
  const session = await getAuthSession(request)
  checkUserNotBanned(session.user)
  const userId = session.user.id

  // Rate limit before R2 write (SECURITY.md §13)
  enforceRateLimit({
    key: `upload:${userId}`,
    limit: RATE_LIMIT_UPLOAD_PER_MINUTE,
    windowMs: RATE_LIMIT_WINDOW_MS,
  })

  let formData: FormData
  try {
    formData = await readBoundedFormData(
      request,
      MAX_FILE_SIZE_BYTES + 64 * 1024,
      `File is too large. Maximum size: ${Math.round(MAX_FILE_SIZE_BYTES / 1048576)}MB.`,
    )
  } catch (error) {
    if (error instanceof AppError) throw error
    throw httpError(400, 'Invalid FormData')
  }

  const file = formData.get('file')
  const conversation = z.uuid().safeParse(formData.get('conversationId'))

  if (!(file instanceof File)) throw httpError(400, 'No file')
  if (!conversation.success) throw httpError(400, 'conversationId required')
  const conversationId = conversation.data

  // Validate conversation ownership
  const [conv] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, conversationId))
  if (!conv || conv.userId !== userId) throw httpError(403, 'Forbidden')

  const mime = (file.type || '').trim()
  const mimeCheck = validateMime(mime)
  if (!mimeCheck.ok)
    throw httpError(
      400,
      'This file type is not supported. Supported: PDF, DOCX, TXT, CSV, images.',
      'ERR-011',
    )

  const sizeCheck = validateSize(file.size)
  if (!sizeCheck.ok)
    throw httpError(
      413,
      `File is too large. Maximum size: ${Math.round(MAX_FILE_SIZE_BYTES / 1048576)}MB.`,
      'ERR-012',
    )

  const buffer = Buffer.from(await file.arrayBuffer())
  const magic = await validateMagicBytes(buffer, mime)
  if (!magic.ok)
    throw httpError(
      400,
      'This file type is not supported. Supported: PDF, DOCX, TXT, CSV, images.',
      'ERR-011',
    )

  const sanitized = sanitizeFilename(file.name)
  const attachmentId = crypto.randomUUID()
  const r2Key = `users/${userId}/attachments/${attachmentId}/${sanitized}`
  const locator = { bucket: env.R2_BUCKET_NAME, key: r2Key }

  await db.transaction(async (tx) => {
    const [currentConversation] = await tx
      .select({
        deletionStartedAt: conversations.deletionStartedAt,
        userId: conversations.userId,
      })
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .for('update')
    if (!currentConversation || currentConversation.userId !== userId) {
      throw httpError(403, 'Forbidden')
    }
    if (currentConversation.deletionStartedAt) {
      throw httpError(409, 'This conversation is being deleted.')
    }
    await tx.insert(attachments).values({
      id: attachmentId,
      userId,
      conversationId,
      messageId: null,
      fileName: sanitized,
      fileSize: file.size,
      mimeType: mime,
      r2Key,
      r2Bucket: locator.bucket,
      processingStatus: 'writing',
      extractedText: null,
    })
  })

  try {
    await putObject({
      bucket: locator.bucket,
      key: r2Key,
      body: buffer,
      contentType: mime,
    })
  } catch (_e) {
    return compensateReservedUpload({
      attachmentId,
      conversationId,
      locator,
      rejection: httpError(
        500,
        'File upload failed. Please try again.',
        'ERR-010',
      ),
      userId,
    })
  }

  const row = await db.transaction(async (tx) => {
    const [currentConversation] = await tx
      .select({
        deletionStartedAt: conversations.deletionStartedAt,
        userId: conversations.userId,
      })
      .from(conversations)
      .where(eq(conversations.id, conversationId))
      .for('update')
    if (
      !currentConversation ||
      currentConversation.userId !== userId ||
      currentConversation.deletionStartedAt
    ) {
      await tx
        .update(attachments)
        .set({ processingStatus: 'compensating' })
        .where(
          and(
            eq(attachments.id, attachmentId),
            eq(attachments.conversationId, conversationId),
            eq(attachments.userId, userId),
          ),
        )
      return undefined
    }
    const [completedReservation] = await tx
      .update(attachments)
      .set({ processingStatus: 'pending' })
      .where(
        and(
          eq(attachments.id, attachmentId),
          eq(attachments.conversationId, conversationId),
          eq(attachments.userId, userId),
        ),
      )
      .returning()
    return completedReservation
  })
  if (!row) {
    return compensateReservedUpload({
      attachmentId,
      conversationId,
      locator,
      rejection: httpError(409, 'This conversation is being deleted.'),
      userId,
    })
  }

  // Trigger RAG processing async; in test await to make assertions deterministic
  try {
    const { processDocument } = await import('../../lib/rag/process')
    if (process.env.NODE_ENV === 'test') {
      await processDocument(attachmentId)
    } else {
      setImmediate(() => {
        void processDocument(attachmentId).catch(() =>
          logServerFailure('document.background_job_failed'),
        )
      })
    }
  } catch {
    logServerFailure('document.background_job_failed')
  }

  return row
}

export async function getAttachmentCore({
  data,
  request,
}: {
  data: { id: string; download?: boolean }
  request: Request
}) {
  const session = await getAuthSession(request)
  const userId = session.user.id

  const parsed = z
    .object({
      id: z.string().uuid(),
      download: z.boolean().optional().default(false),
    })
    .safeParse(data)
  if (!parsed.success)
    throw httpError(400, 'ID lampiran tidak valid.', 'ERR-001')

  const [att] = await db
    .select()
    .from(attachments)
    .where(eq(attachments.id, parsed.data.id))
  if (!att) throw httpError(404, 'Lampiran tidak ditemukan.', 'ERR-003')
  if (att.userId !== userId) throw httpError(403, 'Akses ditolak.', 'ERR-004')
  const [conv] = await db
    .select({ userId: conversations.userId })
    .from(conversations)
    .where(eq(conversations.id, att.conversationId))
    .limit(1)
  if (!conv || conv.userId !== userId)
    throw httpError(403, 'Akses ditolak.', 'ERR-004')
  if (
    att.processingStatus === 'writing' ||
    att.processingStatus === 'compensating' ||
    att.processingStatus === 'cleanup_failed'
  ) {
    throw httpError(
      409,
      'File belum siap diunduh. Silakan coba lagi sebentar.',
      'ERR-013',
    )
  }

  const { body } = await getObject({
    bucket: att.r2Bucket,
    key: att.r2Key,
  })
  const buffer = body
  const isDesignJson = att.mimeType === DESIGN_CANVAS_MIME_TYPE
  const disposition =
    parsed.data.download || isDesignJson ? 'attachment' : 'inline'
  const safeAsciiName = att.fileName.replace(/["\r\n\\]/g, '_')
  const encodedName = encodeURIComponent(att.fileName)
  const isKnownArtifactMime = (
    ALL_ARTIFACT_MIME_TYPES as readonly string[]
  ).includes(att.mimeType)
  const resolvedContentType =
    att.mimeType === 'text/markdown'
      ? 'text/markdown; charset=utf-8'
      : isDesignJson
        ? `${DESIGN_CANVAS_MIME_TYPE}; charset=utf-8`
        : isKnownArtifactMime || validateMime(att.mimeType).ok
          ? att.mimeType
          : 'application/octet-stream'
  const headers: Record<string, string> = {
    'Content-Type': resolvedContentType,
    'Content-Disposition': `${disposition}; filename="${safeAsciiName}"; filename*=UTF-8''${encodedName}`,
    'Content-Length': String(buffer.length),
    'Cache-Control': 'private, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  }
  if (isDesignJson) {
    headers['Content-Security-Policy'] = 'sandbox'
  }
  return new Response(new Uint8Array(buffer), { headers })
}

export async function deleteAttachmentCore({
  data,
  request,
}: {
  data: { id: string }
  request: Request
}) {
  const session = await getAuthSession(request)
  checkUserNotBanned(session.user)
  const userId = session.user.id

  const parsed = z.object({ id: z.string().uuid() }).safeParse(data)
  if (!parsed.success) throw httpError(400, 'Invalid id')

  const [att] = await db
    .select()
    .from(attachments)
    .where(eq(attachments.id, data.id))
  if (!att) throw httpError(404, 'Not found')
  if (att.userId !== userId) throw httpError(403, 'Forbidden')

  const [artifactVersion] = await db
    .select({ id: artifactVersions.id })
    .from(artifactVersions)
    .where(
      and(
        eq(artifactVersions.attachmentId, att.id),
        eq(artifactVersions.conversationId, att.conversationId),
      ),
    )
    .limit(1)
  if (artifactVersion) throw httpError(409, 'This file cannot be deleted.')

  await db
    .update(attachments)
    .set({ processingStatus: 'compensating' })
    .where(and(eq(attachments.id, data.id), eq(attachments.userId, userId)))

  try {
    await deleteObject({ bucket: att.r2Bucket, key: att.r2Key })
  } catch {
    logServerFailure('attachment.deletion_failed')
    await db
      .update(attachments)
      .set({ processingStatus: att.processingStatus })
      .where(and(eq(attachments.id, data.id), eq(attachments.userId, userId)))
    throw httpError(500, 'File deletion failed. Please try again.')
  }
  await db
    .delete(attachments)
    .where(and(eq(attachments.id, data.id), eq(attachments.userId, userId)))
  return { success: true as const }
}

export async function getAttachmentsCore({
  data,
  request,
}: {
  data: { conversationId: string }
  request: Request
}) {
  const session = await getAuthSession(request)
  const userId = session.user.id
  const parsed = z.object({ conversationId: z.string().uuid() }).safeParse(data)
  if (!parsed.success) throw httpError(400, 'Invalid conversationId')
  const [conv] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, data.conversationId))
  if (!conv || conv.userId !== userId) throw httpError(403, 'Forbidden')
  if (env.NODE_ENV === 'production') {
    const { expireStalledDocuments } = await import('../../lib/rag/process')
    await expireStalledDocuments(conv.id, userId)
  }
  const rows = await db
    .select({
      id: attachments.id,
      messageId: attachments.messageId,
      conversationId: attachments.conversationId,
      fileName: attachments.fileName,
      fileSize: attachments.fileSize,
      mimeType: attachments.mimeType,
      processingStatus: attachments.processingStatus,
      createdAt: attachments.createdAt,
    })
    .from(attachments)
    .where(eq(attachments.conversationId, data.conversationId))
  return rows
}

export async function reprocessAttachmentCore({
  data,
  request,
}: {
  data: { id: string }
  request: Request
}) {
  const session = await getAuthSession(request)
  checkUserNotBanned(session.user)
  const userId = session.user.id
  enforceRateLimit({
    key: `reprocess:${userId}`,
    limit: 10,
    windowMs: RATE_LIMIT_WINDOW_MS,
  })
  const parsed = z.object({ id: z.string().uuid() }).safeParse(data)
  if (!parsed.success) throw httpError(400, 'Invalid id')
  const [att] = await db
    .select()
    .from(attachments)
    .where(eq(attachments.id, data.id))
  if (!att) throw httpError(404, 'Not found')
  if (att.userId !== userId) throw httpError(403, 'Forbidden')
  const { reprocessAttachment } = await import('../../lib/rag/process')
  await reprocessAttachment(data.id)
  const [updated] = await db
    .select()
    .from(attachments)
    .where(eq(attachments.id, data.id))
  return updated
}

// TanStack Start wrappers

export const uploadFile = createServerFn({ method: 'POST' }).handler(
  async () => {
    const request = getRequest() as Request
    return uploadFileCore({ request })
  },
)

export const getAttachment = createServerFn({ method: 'GET' })
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data }) => {
    const request = getRequest() as Request
    return getAttachmentCore({ data: data as { id: string }, request })
  })

export const deleteAttachment = createServerFn({ method: 'POST' })
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data }) => {
    const request = getRequest() as Request
    return deleteAttachmentCore({ data: data as { id: string }, request })
  })

export const getAttachments = createServerFn({ method: 'GET' })
  .validator((data: unknown) =>
    z.object({ conversationId: z.string().uuid() }).parse(data),
  )
  .handler(async ({ data }) => {
    const request = getRequest() as Request
    return getAttachmentsCore({
      data: data as { conversationId: string },
      request,
    })
  })

export const reprocessAttachment = createServerFn({ method: 'POST' })
  .validator((data: unknown) => z.object({ id: z.string().uuid() }).parse(data))
  .handler(async ({ data }) => {
    const request = getRequest() as Request
    return reprocessAttachmentCore({ data: data as { id: string }, request })
  })
