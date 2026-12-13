import { and, eq, inArray, isNull, lt, or } from 'drizzle-orm'
import { db } from '../db/index'
import { attachments, documentChunks } from '../db/schema'
import { env } from '../env.server'
import { Capacity, capacityError } from '../security/concurrency'
import { AppError } from '../utils/errors'
import { logServerFailure } from '../utils/server-log'
import { chunkText } from './chunk'
import { RAG_CHUNK_OVERLAP, RAG_CHUNK_SIZE } from './constants'
import { embedTexts } from './embed'
import { extractText } from './extract'

const documents = new Capacity(env.DOCUMENT_CONCURRENCY)

function expiredLease() {
  return and(
    eq(attachments.processingStatus, 'processing'),
    or(
      isNull(attachments.processingLeaseUntil),
      lt(attachments.processingLeaseUntil, new Date()),
    ),
  )
}

export async function expireStalledDocuments(
  conversationId: string,
  userId: string,
) {
  await db
    .update(attachments)
    .set({ processingStatus: 'failed', processingLeaseUntil: null })
    .where(
      and(
        eq(attachments.conversationId, conversationId),
        eq(attachments.userId, userId),
        or(
          expiredLease(),
          and(
            eq(attachments.processingStatus, 'pending'),
            lt(
              attachments.createdAt,
              new Date(Date.now() - env.DOCUMENT_TIMEOUT_MS - 10_000),
            ),
          ),
        ),
      ),
    )
}

export async function processDocument(
  attachmentId: string,
  retry = false,
): Promise<void> {
  const release = documents.acquire()
  if (!release) {
    if (!retry) {
      await db
        .update(attachments)
        .set({ processingStatus: 'failed' })
        .where(
          and(
            eq(attachments.id, attachmentId),
            eq(attachments.processingStatus, 'pending'),
          ),
        )
    }
    throw capacityError()
  }

  const signal = AbortSignal.timeout(env.DOCUMENT_TIMEOUT_MS)
  const lease = new Date(Date.now() + env.DOCUMENT_TIMEOUT_MS + 10_000)
  const ownLease = and(
    eq(attachments.id, attachmentId),
    eq(attachments.processingLeaseUntil, lease),
    eq(attachments.processingStatus, 'processing'),
  )
  try {
    const [attachment] = await db
      .update(attachments)
      .set({ processingStatus: 'processing', processingLeaseUntil: lease })
      .where(
        and(
          eq(attachments.id, attachmentId),
          retry
            ? or(
                inArray(attachments.processingStatus, ['pending', 'failed']),
                expiredLease(),
              )
            : eq(attachments.processingStatus, 'pending'),
        ),
      )
      .returning()
    if (!attachment) {
      if (retry) throw new AppError('Dokumen belum dapat diproses ulang.', 409)
      return
    }

    const text = (
      await extractText({
        r2Bucket: attachment.r2Bucket,
        r2Key: attachment.r2Key,
        mimeType: attachment.mimeType,
        signal,
      })
    ).replaceAll(String.fromCharCode(0), '')
    const chunks = text
      ? chunkText(text, {
          chunkSize: RAG_CHUNK_SIZE,
          overlap: RAG_CHUNK_OVERLAP,
        })
      : []
    if (chunks.length > 512)
      throw new AppError('Dokumen melebihi batas pengindeksan.', 413, 'ERR-014')

    const vectors: number[][] = []
    for (let offset = 0; offset < chunks.length; offset += 32) {
      signal.throwIfAborted()
      vectors.push(
        ...(await embedTexts(
          chunks.slice(offset, offset + 32).map((chunk) => chunk.content),
          signal,
        )),
      )
    }
    signal.throwIfAborted()
    await db.transaction(async (tx) => {
      const [owned] = await tx
        .update(attachments)
        .set({
          processingStatus: 'completed',
          processingLeaseUntil: null,
          extractedText: text.slice(0, 10_000),
        })
        .where(ownLease)
        .returning({ id: attachments.id })
      if (!owned) return
      await tx
        .delete(documentChunks)
        .where(eq(documentChunks.attachmentId, attachmentId))
      if (chunks.length)
        await tx.insert(documentChunks).values(
          chunks.map((chunk, index) => ({
            attachmentId,
            conversationId: attachment.conversationId,
            chunkIndex: chunk.index,
            content: chunk.content,
            embedding: vectors[index],
            metadata: chunk.metadata ?? null,
          })),
        )
    })
  } catch (error) {
    await db
      .update(attachments)
      .set({ processingStatus: 'failed', processingLeaseUntil: null })
      .where(ownLease)
    logServerFailure(
      'document.processing_failed',
      signal.aborted ? 'timeout' : 'processing',
    )
    throw error
  } finally {
    release()
  }
}

export async function reprocessAttachment(attachmentId: string): Promise<void> {
  await processDocument(attachmentId, true)
}
