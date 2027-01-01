import { createHash } from 'node:crypto'
import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import {
  ALL_ARTIFACT_MIME_TYPES,
  ARTIFACT_KINDS,
  type ArtifactDescriptor,
  type ArtifactKind,
  type ArtifactMimeType,
  artifactDescriptorSchema,
  DOCX_MIME_TYPE,
  isDesignCanvasKind,
  isNativeDocumentKind,
  isValidMimeForArtifactKind,
  NATIVE_DOCUMENT_KINDS,
  PDF_MIME_TYPE,
  XLSX_MIME_TYPE,
} from '../../lib/artifacts/contracts'
import { type DatabaseTransaction, db } from '../../lib/db/index'
import {
  artifacts,
  artifactVersions,
  attachments,
  conversations,
  generationRuns,
  messages,
  usageRecords,
} from '../../lib/db/schema'
import {
  DESIGN_MAX_ARTIFACT_BYTES,
  type DesignMeta,
  designMetaSchema,
} from '../../lib/design/contracts'
import {
  MAX_GENERATED_DOCUMENT_BYTES_PER_CONVERSATION,
  MAX_GENERATED_DOCUMENT_BYTES_PER_USER,
  MAX_GENERATED_DOCUMENTS_PER_CONVERSATION,
} from '../../lib/documents/limits'
import { type DocumentSpec, documentSpecSchema } from '../../lib/documents/spec'
import { env } from '../../lib/env.server'
import {
  deleteObject,
  type PutStoredObjectInput,
  putObject,
  type StoredObjectLocator,
} from '../../lib/r2/client'
import {
  ARTIFACT_TITLE_MAX_LENGTH,
  MAX_ARTIFACT_VERSION_BYTES,
} from '../../lib/utils/constants'
import { AppError } from '../../lib/utils/errors'

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/artifact-finalization.ts is server-only')
}

export const FINALIZATION_MODES = [
  'create',
  'revise',
  'fork',
  'manual',
] as const

export type FinalizationMode = (typeof FINALIZATION_MODES)[number]

const uuidSchema = z.string().uuid()

const finalizeUsageSchema = z.object({
  inputTokens: z.number().int().nonnegative().optional(),
  outputTokens: z.number().int().nonnegative().optional(),
  totalTokens: z.number().int().nonnegative().optional(),
  promptTokens: z.number().int().nonnegative().optional(),
  completionTokens: z.number().int().nonnegative().optional(),
})

export type FinalizeUsage = z.infer<typeof finalizeUsageSchema>

const finalizeCommonSchema = z.object({
  userId: z.string().min(1),
  conversationId: uuidSchema,
  messageId: uuidSchema,
  generationId: uuidSchema,
  kind: z.enum(ARTIFACT_KINDS),
  title: z.string().trim().min(1).max(ARTIFACT_TITLE_MAX_LENGTH),
  modelId: z.string().min(1),
  routerModelId: z.string().min(1),
  fileName: z.string().trim().min(1).max(120),
  mimeType: z.enum(ALL_ARTIFACT_MIME_TYPES),
  sourceSpec: documentSpecSchema.nullable().optional(),
  designMeta: designMetaSchema.nullable().optional(),
  bytes: z
    .instanceof(Uint8Array)
    .refine((bytes) => bytes.length > 0, { message: 'empty-bytes' }),
  summary: z.string().min(1),
  usage: finalizeUsageSchema.nullable(),
  timing: z.object({
    latencyMs: z.number().int().nonnegative(),
    timeToFirstTokenMs: z.number().int().nonnegative().nullable(),
  }),
})

function validateArtifactByteLimit(
  data: { kind: ArtifactKind; bytes: Uint8Array },
  ctx: z.RefinementCtx,
) {
  const limit = isDesignCanvasKind(data.kind)
    ? DESIGN_MAX_ARTIFACT_BYTES
    : MAX_ARTIFACT_VERSION_BYTES
  if (data.bytes.length > limit) {
    ctx.addIssue({
      code: 'custom',
      path: ['bytes'],
      message: 'oversized-bytes',
    })
  }
}

export const finalizeArtifactVersionInputSchema = z
  .discriminatedUnion('finalizationMode', [
    finalizeCommonSchema.extend({
      finalizationMode: z.literal('create'),
    }),
    finalizeCommonSchema.extend({
      finalizationMode: z.literal('revise'),
      artifactId: uuidSchema,
      sourceArtifactId: uuidSchema,
      sourceVersionId: uuidSchema,
      expectedCurrentVersionId: uuidSchema,
    }),
    finalizeCommonSchema.extend({
      finalizationMode: z.literal('manual'),
      artifactId: uuidSchema,
      sourceArtifactId: uuidSchema,
      sourceVersionId: uuidSchema,
      expectedCurrentVersionId: uuidSchema,
    }),
    finalizeCommonSchema.extend({
      finalizationMode: z.literal('fork'),
      sourceArtifactId: uuidSchema,
      sourceVersionId: uuidSchema,
      expectedCurrentVersionId: uuidSchema,
    }),
  ])
  .superRefine(validateArtifactByteLimit)

export type FinalizeArtifactVersionInput = z.infer<
  typeof finalizeArtifactVersionInputSchema
>

export type FinalizeStorageOverrides = {
  putObject?: (input: PutStoredObjectInput) => Promise<void>
  deleteObject?: (locator: StoredObjectLocator) => Promise<void>
  generateId?: () => string
}

export function computeContentSha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function buildArtifactObjectKey({
  userId,
  attachmentId,
  fileName,
}: {
  userId: string
  attachmentId: string
  fileName: string
}): string {
  const leaf =
    fileName
      .split('/')
      .pop()
      ?.split('\\')
      .pop()
      ?.replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/^\.+/, '')
      .trim() || 'artifact.md'
  const safeLeaf = leaf.length > 0 ? leaf : 'artifact.md'
  return `users/${userId}/attachments/${attachmentId}/${safeLeaf}`
}

export function buildChangeSummary(
  mode: FinalizationMode,
  version: number,
): string {
  if (mode === 'manual') return 'Manual source revision'
  if (mode === 'revise') return `Revised to version ${version}`
  if (mode === 'fork') return 'Forked artifact'
  return 'Created artifact'
}

function staleArtifactError(): AppError {
  return new AppError(
    'Artifact changed during generation. Review the latest version and retry.',
    409,
    'ERR-003',
  )
}

function generationInactiveError(): AppError {
  return new AppError('Generation no longer active', 409, 'ERR-003')
}

type CommitArgs = {
  mode: FinalizationMode
  userId: string
  conversationId: string
  messageId: string
  generationId: string
  kind: ArtifactKind
  title: string
  modelId: string
  routerModelId: string
  fileName: string
  fileSize: number
  mimeType: ArtifactMimeType
  sourceSpec: DocumentSpec | null
  designMeta: DesignMeta | null
  summary: string
  usage: FinalizeUsage | null
  latencyMs: number
  timeToFirstTokenMs: number | null
  markdown: string | null
  contentSha256: string
  attachmentId: string
  artifactId: string
  versionId: string
  r2Key: string
  r2Bucket: string
  sourceArtifactId: string | null
  sourceVersionId: string | null
  expectedCurrentVersionId: string | null
}

type CommitResult =
  | { descriptor: ArtifactDescriptor; status: 'committed' }
  | { status: 'conversation-deleting' }

async function commitFinalizedVersion(
  tx: DatabaseTransaction,
  args: CommitArgs,
): Promise<CommitResult> {
  const [conversation] = await tx
    .select({
      deletionStartedAt: conversations.deletionStartedAt,
      userId: conversations.userId,
    })
    .from(conversations)
    .where(eq(conversations.id, args.conversationId))
    .for('update')
  if (!conversation || conversation.userId !== args.userId) {
    throw new AppError('Forbidden', 403, 'ERR-003')
  }
  if (conversation.deletionStartedAt) {
    await tx
      .update(attachments)
      .set({ processingStatus: 'compensating' })
      .where(
        and(
          eq(attachments.id, args.attachmentId),
          eq(attachments.conversationId, args.conversationId),
          eq(attachments.userId, args.userId),
        ),
      )
    return { status: 'conversation-deleting' }
  }

  const current = await tx
    .select({
      status: generationRuns.status,
      messageId: generationRuns.messageId,
      conversationId: generationRuns.conversationId,
    })
    .from(generationRuns)
    .where(eq(generationRuns.id, args.generationId))
    .for('update')
  if (
    current[0]?.status !==
      (args.mode === 'manual' ? 'completed' : 'streaming') ||
    current[0]?.messageId !== args.messageId ||
    current[0]?.conversationId !== args.conversationId
  ) {
    throw generationInactiveError()
  }

  let versionNumber: number
  if (args.mode === 'revise' || args.mode === 'manual') {
    const rows = await tx
      .select()
      .from(artifacts)
      .where(eq(artifacts.id, args.artifactId))
      .for('update')
    const artifact = rows[0]
    if (
      !artifact ||
      artifact.userId !== args.userId ||
      artifact.conversationId !== args.conversationId
    ) {
      throw new AppError('Forbidden', 403, 'ERR-003')
    }
    if (artifact.kind !== args.kind) {
      throw new AppError('Artifact kind mismatch', 400, 'ERR-003')
    }
    if (artifact.currentVersionId !== args.expectedCurrentVersionId) {
      throw staleArtifactError()
    }
    const [pointer] = await tx
      .select({ version: artifactVersions.version })
      .from(artifactVersions)
      .where(eq(artifactVersions.id, artifact.currentVersionId ?? ''))
      .limit(1)
    if (!pointer) throw staleArtifactError()
    versionNumber = pointer.version + 1
  } else {
    if (args.mode === 'fork') {
      const rows = await tx
        .select()
        .from(artifacts)
        .where(eq(artifacts.id, args.sourceArtifactId ?? ''))
        .for('update')
      const source = rows[0]
      if (
        !source ||
        source.userId !== args.userId ||
        source.conversationId !== args.conversationId
      ) {
        throw new AppError('Forbidden', 403, 'ERR-003')
      }
      if (source.currentVersionId !== args.expectedCurrentVersionId) {
        throw staleArtifactError()
      }
    }
    versionNumber = 1
    await tx.insert(artifacts).values({
      id: args.artifactId,
      userId: args.userId,
      conversationId: args.conversationId,
      kind: args.kind,
      title: args.title,
      currentVersionId: null,
    })
  }

  await tx
    .update(attachments)
    .set({ processingStatus: 'completed' })
    .where(
      and(
        eq(attachments.id, args.attachmentId),
        eq(attachments.conversationId, args.conversationId),
        eq(attachments.userId, args.userId),
      ),
    )
  await tx.insert(artifactVersions).values({
    id: args.versionId,
    artifactId: args.artifactId,
    conversationId: args.conversationId,
    version: versionNumber,
    sourceVersionId: args.sourceVersionId,
    attachmentId: args.attachmentId,
    generationRunId: args.generationId,
    title: args.title,
    contentSha256: args.contentSha256,
    sourceSpec: args.sourceSpec,
    designMeta: args.designMeta,
    createdByModelId: args.modelId,
    createdByRouterModelId: args.routerModelId,
    changeSummary: buildChangeSummary(args.mode, versionNumber),
    revisionOrigin: args.mode === 'manual' ? 'manual' : 'model',
  })
  if (args.mode === 'revise' || args.mode === 'manual') {
    await tx
      .update(artifacts)
      .set({
        currentVersionId: args.versionId,
        title: args.title,
        updatedAt: new Date(),
      })
      .where(eq(artifacts.id, args.artifactId))
  } else {
    await tx
      .update(artifacts)
      .set({ currentVersionId: args.versionId })
      .where(eq(artifacts.id, args.artifactId))
  }

  if (args.mode !== 'manual') {
    await tx
      .update(messages)
      .set({
        content: sql`case when ${messages.content} = '' then ${args.summary} else ${messages.content} || '\n\n' || ${args.summary} end`,
      })
      .where(
        and(
          eq(messages.id, args.messageId),
          eq(messages.conversationId, args.conversationId),
        ),
      )
    await tx
      .update(generationRuns)
      .set({
        ...(args.markdown !== null ? { content: args.markdown } : {}),
        promptTokens:
          args.usage?.inputTokens ?? args.usage?.promptTokens ?? null,
        completionTokens:
          args.usage?.outputTokens ?? args.usage?.completionTokens ?? null,
        totalTokens: args.usage?.totalTokens ?? null,
        latencyMs: args.latencyMs,
        timeToFirstTokenMs: args.timeToFirstTokenMs,
        status: 'completed',
        completedAt: new Date(),
        sourceArtifactId: args.sourceArtifactId,
        sourceVersionId: args.sourceVersionId,
      })
      .where(eq(generationRuns.id, args.generationId))
    if (args.usage) {
      await tx.insert(usageRecords).values({
        userId: args.userId,
        generationRunId: args.generationId,
        modelId: args.modelId,
        promptTokens: args.usage.inputTokens ?? args.usage.promptTokens ?? 0,
        completionTokens:
          args.usage.outputTokens ?? args.usage.completionTokens ?? 0,
        totalTokens: args.usage.totalTokens ?? 0,
      })
    }
  }
  return {
    descriptor: artifactDescriptorSchema.parse({
      artifactId: args.artifactId,
      versionId: args.versionId,
      attachmentId: args.attachmentId,
      generationId: args.generationId,
      kind: args.kind,
      title: args.title,
      fileName: args.fileName,
      fileSize: args.fileSize,
      mimeType: args.mimeType,
      version: versionNumber,
      modelId: args.modelId,
      routerModelId: args.routerModelId,
      ...(args.designMeta ? { designMeta: args.designMeta } : {}),
    }),
    status: 'committed',
  }
}

async function compensateFinalization({
  attachmentId,
  conversationId,
  locator,
  rejection,
  removeObject,
  userId,
}: {
  attachmentId: string
  conversationId: string
  locator: StoredObjectLocator
  rejection: unknown
  removeObject: (locator: StoredObjectLocator) => Promise<void>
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
    await removeObject(locator)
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
    throw new AppError('Artifact cleanup failed.', 500, 'ERR-013')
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

export async function finalizeArtifactVersion(
  rawInput: FinalizeArtifactVersionInput,
  overrides: FinalizeStorageOverrides = {},
): Promise<ArtifactDescriptor> {
  const input = finalizeArtifactVersionInputSchema.parse(rawInput)
  if (!isValidMimeForArtifactKind(input.kind, input.mimeType)) {
    throw new AppError('Artifact MIME type mismatch', 400, 'ERR-003')
  }
  const writeObject = overrides.putObject ?? putObject
  const removeObject = overrides.deleteObject ?? deleteObject
  const newId = overrides.generateId ?? (() => crypto.randomUUID())

  const [conversation] = await db
    .select()
    .from(conversations)
    .where(eq(conversations.id, input.conversationId))
    .limit(1)
  if (!conversation || conversation.userId !== input.userId) {
    throw new AppError('Forbidden', 403, 'ERR-003')
  }
  const [message] = await db
    .select({ id: messages.id })
    .from(messages)
    .where(
      and(
        eq(messages.id, input.messageId),
        eq(messages.conversationId, input.conversationId),
      ),
    )
    .limit(1)
  if (!message) throw new AppError('Message not found', 404, 'ERR-003')
  const [generation] = await db
    .select({ id: generationRuns.id })
    .from(generationRuns)
    .where(
      and(
        eq(generationRuns.id, input.generationId),
        eq(generationRuns.conversationId, input.conversationId),
      ),
    )
    .limit(1)
  if (!generation) throw new AppError('Generation not found', 404, 'ERR-003')

  if (
    input.finalizationMode === 'revise' ||
    input.finalizationMode === 'manual'
  ) {
    const [artifact] = await db
      .select()
      .from(artifacts)
      .where(eq(artifacts.id, input.artifactId))
      .limit(1)
    if (
      !artifact ||
      artifact.userId !== input.userId ||
      artifact.conversationId !== input.conversationId
    ) {
      throw new AppError('Forbidden', 403, 'ERR-003')
    }
    if (artifact.kind !== input.kind) {
      throw new AppError('Artifact kind mismatch', 400, 'ERR-003')
    }
    const [source] = await db
      .select({ id: artifactVersions.id })
      .from(artifactVersions)
      .where(
        and(
          eq(artifactVersions.id, input.sourceVersionId),
          eq(artifactVersions.artifactId, input.artifactId),
          eq(artifactVersions.conversationId, input.conversationId),
        ),
      )
      .limit(1)
    if (!source)
      throw new AppError('Artifact version not found.', 404, 'ERR-003')
  } else if (input.finalizationMode === 'fork') {
    const [sourceArtifact] = await db
      .select()
      .from(artifacts)
      .where(eq(artifacts.id, input.sourceArtifactId))
      .limit(1)
    if (
      !sourceArtifact ||
      sourceArtifact.userId !== input.userId ||
      sourceArtifact.conversationId !== input.conversationId
    ) {
      throw new AppError('Forbidden', 403, 'ERR-003')
    }
    const [source] = await db
      .select({ id: artifactVersions.id })
      .from(artifactVersions)
      .where(
        and(
          eq(artifactVersions.id, input.sourceVersionId),
          eq(artifactVersions.artifactId, input.sourceArtifactId),
          eq(artifactVersions.conversationId, input.conversationId),
        ),
      )
      .limit(1)
    if (!source)
      throw new AppError('Artifact version not found.', 404, 'ERR-003')
  }

  const contentSha256 = computeContentSha256(input.bytes)
  const fileSize = input.bytes.length
  const attachmentId = newId()
  const artifactId =
    input.finalizationMode === 'revise' || input.finalizationMode === 'manual'
      ? input.artifactId
      : newId()
  const versionId = newId()
  const r2Key = buildArtifactObjectKey({
    userId: input.userId,
    attachmentId,
    fileName: input.fileName,
  })
  const locator: StoredObjectLocator = {
    bucket: env.R2_BUCKET_NAME,
    key: r2Key,
  }
  await db.transaction(async (tx) => {
    const [currentConversation] = await tx
      .select({
        deletionStartedAt: conversations.deletionStartedAt,
        userId: conversations.userId,
      })
      .from(conversations)
      .where(eq(conversations.id, input.conversationId))
      .for('update')
    if (!currentConversation || currentConversation.userId !== input.userId) {
      throw new AppError('Forbidden', 403, 'ERR-003')
    }
    if (currentConversation.deletionStartedAt) {
      throw new AppError('This conversation is being deleted.', 409, 'ERR-003')
    }
    if (isNativeDocumentKind(input.kind)) {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`doc_quota:${input.userId}`}))`,
      )
      await assertNativeDocumentStorageQuota(tx, {
        userId: input.userId,
        conversationId: input.conversationId,
        additionalBytes: fileSize,
      })
    }
    await tx.insert(attachments).values({
      id: attachmentId,
      userId: input.userId,
      conversationId: input.conversationId,
      messageId: input.messageId,
      fileName: input.fileName,
      fileSize,
      mimeType: input.mimeType,
      r2Key,
      r2Bucket: locator.bucket,
      processingStatus: 'writing',
      extractedText: null,
    })
  })

  try {
    await writeObject({
      bucket: locator.bucket,
      key: locator.key,
      body: input.bytes,
      contentType: input.mimeType,
    })
  } catch (error) {
    return compensateFinalization({
      attachmentId,
      conversationId: input.conversationId,
      locator,
      rejection: error,
      removeObject,
      userId: input.userId,
    })
  }

  const markdown =
    isNativeDocumentKind(input.kind) || isDesignCanvasKind(input.kind)
      ? null
      : Buffer.from(input.bytes).toString('utf8')
  let result: CommitResult
  try {
    result = await db.transaction((tx) =>
      commitFinalizedVersion(tx, {
        mode: input.finalizationMode,
        userId: input.userId,
        conversationId: input.conversationId,
        messageId: input.messageId,
        generationId: input.generationId,
        kind: input.kind,
        title: input.title,
        modelId: input.modelId,
        routerModelId: input.routerModelId,
        fileName: input.fileName,
        fileSize,
        mimeType: input.mimeType,
        sourceSpec: input.sourceSpec ?? null,
        designMeta: input.designMeta ?? null,
        summary: input.summary,
        usage: input.usage,
        latencyMs: input.timing.latencyMs,
        timeToFirstTokenMs: input.timing.timeToFirstTokenMs,
        markdown,
        contentSha256,
        attachmentId,
        artifactId,
        versionId,
        r2Key,
        r2Bucket: locator.bucket,
        sourceArtifactId:
          input.finalizationMode === 'create' ? null : input.sourceArtifactId,
        sourceVersionId:
          input.finalizationMode === 'create' ? null : input.sourceVersionId,
        expectedCurrentVersionId:
          input.finalizationMode === 'create'
            ? null
            : input.expectedCurrentVersionId,
      }),
    )
  } catch (error) {
    return compensateFinalization({
      attachmentId,
      conversationId: input.conversationId,
      locator,
      rejection: error,
      removeObject,
      userId: input.userId,
    })
  }
  if (result.status === 'conversation-deleting') {
    return compensateFinalization({
      attachmentId,
      conversationId: input.conversationId,
      locator,
      rejection: new AppError(
        'This conversation is being deleted.',
        409,
        'ERR-003',
      ),
      removeObject,
      userId: input.userId,
    })
  }
  return result.descriptor
}

export const commitNativeDocumentInputSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('create'),
    userId: z.string().min(1),
    conversationId: uuidSchema,
    messageId: uuidSchema,
    generationId: uuidSchema,
    kind: z.enum(['pdf', 'docx', 'xlsx']),
    title: z.string().trim().min(1).max(ARTIFACT_TITLE_MAX_LENGTH),
    modelId: z.string().min(1),
    routerModelId: z.string().min(1),
    fileName: z.string().trim().min(1).max(120),
    mimeType: z.enum(ALL_ARTIFACT_MIME_TYPES),
    sourceSpec: documentSpecSchema,
    bytes: z
      .instanceof(Uint8Array)
      .refine((bytes) => bytes.length > 0, { message: 'empty-bytes' })
      .refine((bytes) => bytes.length <= 5 * 1024 * 1024, {
        message: 'oversized-bytes',
      }),
    changeSummary: z.string().trim().min(1).max(200).optional(),
  }),
  z.object({
    mode: z.literal('revise'),
    userId: z.string().min(1),
    conversationId: uuidSchema,
    messageId: uuidSchema,
    generationId: uuidSchema,
    kind: z.enum(['pdf', 'docx', 'xlsx']),
    title: z.string().trim().min(1).max(ARTIFACT_TITLE_MAX_LENGTH),
    modelId: z.string().min(1),
    routerModelId: z.string().min(1),
    fileName: z.string().trim().min(1).max(120),
    mimeType: z.enum(ALL_ARTIFACT_MIME_TYPES),
    sourceSpec: documentSpecSchema,
    bytes: z
      .instanceof(Uint8Array)
      .refine((bytes) => bytes.length > 0, { message: 'empty-bytes' })
      .refine((bytes) => bytes.length <= 5 * 1024 * 1024, {
        message: 'oversized-bytes',
      }),
    artifactId: uuidSchema,
    sourceVersionId: uuidSchema,
    expectedCurrentVersionId: uuidSchema,
    changeSummary: z.string().trim().min(1).max(200).optional(),
  }),
  z.object({
    mode: z.literal('fork'),
    userId: z.string().min(1),
    conversationId: uuidSchema,
    messageId: uuidSchema,
    generationId: uuidSchema,
    kind: z.enum(['pdf', 'docx', 'xlsx']),
    title: z.string().trim().min(1).max(ARTIFACT_TITLE_MAX_LENGTH),
    modelId: z.string().min(1),
    routerModelId: z.string().min(1),
    fileName: z.string().trim().min(1).max(120),
    mimeType: z.enum(ALL_ARTIFACT_MIME_TYPES),
    sourceSpec: documentSpecSchema,
    bytes: z
      .instanceof(Uint8Array)
      .refine((bytes) => bytes.length > 0, { message: 'empty-bytes' })
      .refine((bytes) => bytes.length <= 5 * 1024 * 1024, {
        message: 'oversized-bytes',
      }),
    sourceArtifactId: uuidSchema,
    sourceVersionId: uuidSchema,
    changeSummary: z.string().trim().min(1).max(200).optional(),
  }),
])

export type CommitNativeDocumentInput = z.infer<
  typeof commitNativeDocumentInputSchema
>

const NATIVE_DOCUMENT_MIME_TYPES = [
  PDF_MIME_TYPE,
  DOCX_MIME_TYPE,
  XLSX_MIME_TYPE,
] as const

type QuotaExecutor = typeof db | DatabaseTransaction

async function readNativeDocumentUsage(
  executor: QuotaExecutor,
  scope: { userId: string; conversationId?: string },
): Promise<{ count: number; bytes: number }> {
  const artifactFilters = [
    eq(artifacts.userId, scope.userId),
    inArray(artifacts.kind, [...NATIVE_DOCUMENT_KINDS]),
    eq(attachments.processingStatus, 'completed'),
  ]
  const writingFilters = [
    eq(attachments.userId, scope.userId),
    eq(attachments.processingStatus, 'writing'),
    isNotNull(attachments.messageId),
    inArray(attachments.mimeType, [...NATIVE_DOCUMENT_MIME_TYPES]),
  ]
  if (scope.conversationId) {
    artifactFilters.push(eq(artifacts.conversationId, scope.conversationId))
    writingFilters.push(eq(attachments.conversationId, scope.conversationId))
  }

  const [committedRow] = await executor
    .select({
      cnt: sql<string>`count(*)`,
      bytes: sql<string>`coalesce(sum(${attachments.fileSize}), 0)`,
    })
    .from(artifactVersions)
    .innerJoin(artifacts, eq(artifacts.id, artifactVersions.artifactId))
    .innerJoin(attachments, eq(attachments.id, artifactVersions.attachmentId))
    .where(and(...artifactFilters))

  const [writingRow] = await executor
    .select({
      cnt: sql<string>`count(*)`,
      bytes: sql<string>`coalesce(sum(${attachments.fileSize}), 0)`,
    })
    .from(attachments)
    .where(and(...writingFilters))

  return {
    count: Number(committedRow?.cnt ?? 0) + Number(writingRow?.cnt ?? 0),
    bytes: Number(committedRow?.bytes ?? 0) + Number(writingRow?.bytes ?? 0),
  }
}

export async function assertNativeDocumentStorageQuota(
  executor: QuotaExecutor,
  input: {
    userId: string
    conversationId: string
    additionalBytes: number
  },
): Promise<void> {
  const convUsage = await readNativeDocumentUsage(executor, {
    userId: input.userId,
    conversationId: input.conversationId,
  })
  const projectedConvCount = convUsage.count + 1
  if (projectedConvCount > MAX_GENERATED_DOCUMENTS_PER_CONVERSATION) {
    throw new AppError(
      'Batas jumlah dokumen yang dihasilkan dalam percakapan ini telah tercapai.',
      413,
      'ERR-012',
    )
  }
  if (
    convUsage.bytes + input.additionalBytes >
    MAX_GENERATED_DOCUMENT_BYTES_PER_CONVERSATION
  ) {
    throw new AppError(
      'Batas ukuran penyimpanan dokumen dalam percakapan ini telah tercapai.',
      413,
      'ERR-012',
    )
  }

  const userUsage = await readNativeDocumentUsage(executor, {
    userId: input.userId,
  })
  if (
    userUsage.bytes + input.additionalBytes >
    MAX_GENERATED_DOCUMENT_BYTES_PER_USER
  ) {
    throw new AppError(
      'Batas penyimpanan dokumen akun Anda telah tercapai.',
      413,
      'ERR-012',
    )
  }
}

export async function commitNativeDocumentArtifact(
  rawInput: CommitNativeDocumentInput,
  overrides: FinalizeStorageOverrides = {},
): Promise<ArtifactDescriptor> {
  const input = commitNativeDocumentInputSchema.parse(rawInput)
  if (!isValidMimeForArtifactKind(input.kind, input.mimeType)) {
    throw new AppError('Artifact MIME type mismatch', 400, 'ERR-003')
  }
  const writeObject = overrides.putObject ?? putObject
  const removeObject = overrides.deleteObject ?? deleteObject
  const newId = overrides.generateId ?? (() => crypto.randomUUID())

  const [conversation] = await db
    .select({
      userId: conversations.userId,
      deletionStartedAt: conversations.deletionStartedAt,
    })
    .from(conversations)
    .where(eq(conversations.id, input.conversationId))
    .limit(1)
  if (!conversation || conversation.userId !== input.userId) {
    throw new AppError('Forbidden', 403, 'ERR-003')
  }
  if (conversation.deletionStartedAt) {
    throw new AppError('This conversation is being deleted.', 409, 'ERR-003')
  }

  const contentSha256 = computeContentSha256(input.bytes)
  const fileSize = input.bytes.length
  const attachmentId = newId()
  const artifactId = input.mode === 'revise' ? input.artifactId : newId()
  const versionId = newId()
  const r2Key = buildArtifactObjectKey({
    userId: input.userId,
    attachmentId,
    fileName: input.fileName,
  })
  const locator: StoredObjectLocator = {
    bucket: env.R2_BUCKET_NAME,
    key: r2Key,
  }

  await db.transaction(async (tx) => {
    const [currentConversation] = await tx
      .select({
        deletionStartedAt: conversations.deletionStartedAt,
        userId: conversations.userId,
      })
      .from(conversations)
      .where(eq(conversations.id, input.conversationId))
      .for('update')
    if (!currentConversation || currentConversation.userId !== input.userId) {
      throw new AppError('Forbidden', 403, 'ERR-003')
    }
    if (currentConversation.deletionStartedAt) {
      throw new AppError('This conversation is being deleted.', 409, 'ERR-003')
    }
    if (isNativeDocumentKind(input.kind)) {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${`doc_quota:${input.userId}`}))`,
      )
      await assertNativeDocumentStorageQuota(tx, {
        userId: input.userId,
        conversationId: input.conversationId,
        additionalBytes: fileSize,
      })
    }
    await tx.insert(attachments).values({
      id: attachmentId,
      userId: input.userId,
      conversationId: input.conversationId,
      messageId: input.messageId,
      fileName: input.fileName,
      fileSize,
      mimeType: input.mimeType,
      r2Key,
      r2Bucket: locator.bucket,
      processingStatus: 'writing',
      extractedText: null,
    })
  })

  try {
    await writeObject({
      bucket: locator.bucket,
      key: locator.key,
      body: input.bytes,
      contentType: input.mimeType,
    })
  } catch (error) {
    return compensateFinalization({
      attachmentId,
      conversationId: input.conversationId,
      locator,
      rejection: error,
      removeObject,
      userId: input.userId,
    })
  }

  let committed: CommitResult
  try {
    committed = await db.transaction(async (tx) => {
      const [currentConversation] = await tx
        .select({
          deletionStartedAt: conversations.deletionStartedAt,
          userId: conversations.userId,
        })
        .from(conversations)
        .where(eq(conversations.id, input.conversationId))
        .for('update')
      if (!currentConversation || currentConversation.userId !== input.userId) {
        throw new AppError('Forbidden', 403, 'ERR-003')
      }
      if (currentConversation.deletionStartedAt) {
        await tx
          .update(attachments)
          .set({ processingStatus: 'compensating' })
          .where(
            and(
              eq(attachments.id, attachmentId),
              eq(attachments.conversationId, input.conversationId),
              eq(attachments.userId, input.userId),
            ),
          )
        return { status: 'conversation-deleting' as const }
      }

      const [run] = await tx
        .select({
          status: generationRuns.status,
          messageId: generationRuns.messageId,
          conversationId: generationRuns.conversationId,
        })
        .from(generationRuns)
        .where(eq(generationRuns.id, input.generationId))
        .for('update')
      if (
        run?.status !== 'streaming' ||
        run.messageId !== input.messageId ||
        run.conversationId !== input.conversationId
      ) {
        throw generationInactiveError()
      }

      let versionNumber = 1
      const sourceVersionId =
        input.mode === 'create' ? null : input.sourceVersionId
      const sourceArtifactId =
        input.mode === 'revise'
          ? input.artifactId
          : input.mode === 'fork'
            ? input.sourceArtifactId
            : null

      if (input.mode === 'revise') {
        const [artifact] = await tx
          .select()
          .from(artifacts)
          .where(eq(artifacts.id, input.artifactId))
          .for('update')
        if (
          !artifact ||
          artifact.userId !== input.userId ||
          artifact.conversationId !== input.conversationId
        ) {
          throw new AppError('Forbidden', 403, 'ERR-003')
        }
        if (artifact.kind !== input.kind) {
          throw new AppError(
            'Cannot change document format in-place. Use convert mode instead.',
            400,
            'ERR-003',
          )
        }
        if (artifact.currentVersionId !== input.expectedCurrentVersionId) {
          throw staleArtifactError()
        }
        const [pointer] = await tx
          .select({ version: artifactVersions.version })
          .from(artifactVersions)
          .where(eq(artifactVersions.id, artifact.currentVersionId ?? ''))
          .limit(1)
        if (!pointer) throw staleArtifactError()
        versionNumber = pointer.version + 1
      } else {
        if (input.mode === 'fork') {
          const [source] = await tx
            .select()
            .from(artifacts)
            .where(eq(artifacts.id, input.sourceArtifactId))
            .for('update')
          if (
            !source ||
            source.userId !== input.userId ||
            source.conversationId !== input.conversationId
          ) {
            throw new AppError('Forbidden', 403, 'ERR-003')
          }
          const [sourceVer] = await tx
            .select({ id: artifactVersions.id })
            .from(artifactVersions)
            .where(
              and(
                eq(artifactVersions.id, input.sourceVersionId),
                eq(artifactVersions.artifactId, input.sourceArtifactId),
                eq(artifactVersions.conversationId, input.conversationId),
              ),
            )
            .limit(1)
          if (!sourceVer) {
            throw new AppError('Artifact version not found.', 404, 'ERR-003')
          }
        }
        await tx.insert(artifacts).values({
          id: artifactId,
          userId: input.userId,
          conversationId: input.conversationId,
          kind: input.kind,
          title: input.title,
          currentVersionId: null,
        })
      }

      await tx
        .update(attachments)
        .set({ processingStatus: 'completed' })
        .where(
          and(
            eq(attachments.id, attachmentId),
            eq(attachments.conversationId, input.conversationId),
            eq(attachments.userId, input.userId),
          ),
        )

      await tx.insert(artifactVersions).values({
        id: versionId,
        artifactId,
        conversationId: input.conversationId,
        version: versionNumber,
        sourceVersionId,
        attachmentId,
        generationRunId: input.generationId,
        title: input.title,
        contentSha256,
        sourceSpec: input.sourceSpec,
        createdByModelId: input.modelId,
        createdByRouterModelId: input.routerModelId,
        changeSummary:
          input.changeSummary ?? buildChangeSummary(input.mode, versionNumber),
      })

      await tx
        .update(artifacts)
        .set({
          currentVersionId: versionId,
          title: input.title,
          updatedAt: new Date(),
        })
        .where(eq(artifacts.id, artifactId))

      await tx
        .update(generationRuns)
        .set({
          sourceArtifactId,
          sourceVersionId,
        })
        .where(eq(generationRuns.id, input.generationId))

      return {
        descriptor: artifactDescriptorSchema.parse({
          artifactId,
          versionId,
          attachmentId,
          generationId: input.generationId,
          kind: input.kind,
          title: input.title,
          fileName: input.fileName,
          fileSize,
          mimeType: input.mimeType,
          version: versionNumber,
          modelId: input.modelId,
          routerModelId: input.routerModelId,
        }),
        status: 'committed' as const,
      }
    })
  } catch (error) {
    return compensateFinalization({
      attachmentId,
      conversationId: input.conversationId,
      locator,
      rejection: error,
      removeObject,
      userId: input.userId,
    })
  }

  if (committed.status === 'conversation-deleting') {
    return compensateFinalization({
      attachmentId,
      conversationId: input.conversationId,
      locator,
      rejection: new AppError(
        'This conversation is being deleted.',
        409,
        'ERR-003',
      ),
      removeObject,
      userId: input.userId,
    })
  }
  return committed.descriptor
}
