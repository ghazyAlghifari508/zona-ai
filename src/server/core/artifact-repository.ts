import { and, desc, eq, inArray } from 'drizzle-orm'
import type {
  ArtifactDetail,
  ArtifactKind,
  ArtifactMimeType,
  ArtifactSummary,
  ArtifactVersionDescriptor,
} from '../../lib/artifacts/contracts'
import {
  ARTIFACT_MIME_TYPE_BY_KIND,
  isDesignCanvasKind,
  isNativeDocumentKind,
  NATIVE_DOCUMENT_KINDS,
} from '../../lib/artifacts/contracts'
import { db } from '../../lib/db/index'
import {
  artifacts,
  artifactVersions,
  attachments,
  conversations,
  generationRuns,
} from '../../lib/db/schema'
import {
  type DesignCanvasLayoutPatch,
  type DesignCanvasLayoutState,
  type DesignMeta,
  designCanvasLayoutStateSchema,
  designMetaSchema,
  mergeDesignLayoutState,
} from '../../lib/design/contracts'
import type { DocumentSpec } from '../../lib/documents/spec'
import type { StoredObjectLocator } from '../../lib/r2/client'
import { AppError } from '../../lib/utils/errors'

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/artifact-repository.ts is server-only')
}

export type OwnedArtifactVersionSource = {
  artifactId: string
  versionId: string
  conversationId: string
  attachmentId: string
  generationId: string
  messageId: string
  kind: ArtifactKind
  title: string
  version: number
  fileName: string
  fileSize: number
  mimeType: ArtifactMimeType
  modelId: string
  routerModelId: string
  contentSha256: string | null
  sourceSpec: DocumentSpec | null
  designMeta: DesignMeta | null
  locator: StoredObjectLocator
}

type OwnedArtifactVersionRow = {
  artifactId: string
  artifactKind: ArtifactKind
  artifactTitle: string
  currentVersionId: string | null
  layoutState: DesignCanvasLayoutState | null
  artifactCreatedAt: Date | null
  artifactUpdatedAt: Date | null
  versionId: string
  version: number
  sourceVersionId: string | null
  versionTitle: string
  contentSha256: string | null
  sourceSpec: DocumentSpec | null
  designMeta: DesignMeta | null
  changeSummary: string
  versionCreatedAt: Date | null
  attachmentId: string
  fileName: string
  fileSize: number
  mimeType: string
  r2Bucket: string
  r2Key: string
  modelId: string
  routerModelId: string
  generationId: string
  messageId: string
  conversationId: string
}

const ownedArtifactVersionProjection = {
  artifactId: artifacts.id,
  artifactKind: artifacts.kind,
  artifactTitle: artifacts.title,
  currentVersionId: artifacts.currentVersionId,
  layoutState: artifacts.layoutState,
  artifactCreatedAt: artifacts.createdAt,
  artifactUpdatedAt: artifacts.updatedAt,
  versionId: artifactVersions.id,
  version: artifactVersions.version,
  sourceVersionId: artifactVersions.sourceVersionId,
  versionTitle: artifactVersions.title,
  contentSha256: artifactVersions.contentSha256,
  sourceSpec: artifactVersions.sourceSpec,
  designMeta: artifactVersions.designMeta,
  changeSummary: artifactVersions.changeSummary,
  versionCreatedAt: artifactVersions.createdAt,
  attachmentId: attachments.id,
  fileName: attachments.fileName,
  fileSize: attachments.fileSize,
  mimeType: attachments.mimeType,
  r2Bucket: attachments.r2Bucket,
  r2Key: attachments.r2Key,
  modelId: artifactVersions.createdByModelId,
  routerModelId: artifactVersions.createdByRouterModelId,
  generationId: generationRuns.id,
  messageId: generationRuns.messageId,
  conversationId: conversations.id,
}

function ownedArtifactVersionQuery(userId: string) {
  return db
    .select(ownedArtifactVersionProjection)
    .from(artifacts)
    .innerJoin(
      conversations,
      and(
        eq(conversations.id, artifacts.conversationId),
        eq(conversations.userId, artifacts.userId),
        eq(conversations.userId, userId),
      ),
    )
    .innerJoin(
      artifactVersions,
      and(
        eq(artifactVersions.artifactId, artifacts.id),
        eq(artifactVersions.conversationId, artifacts.conversationId),
      ),
    )
    .innerJoin(
      attachments,
      and(
        eq(attachments.id, artifactVersions.attachmentId),
        eq(attachments.conversationId, artifacts.conversationId),
        eq(attachments.userId, userId),
      ),
    )
    .innerJoin(
      generationRuns,
      and(
        eq(generationRuns.id, artifactVersions.generationRunId),
        eq(generationRuns.conversationId, artifacts.conversationId),
        eq(generationRuns.messageId, attachments.messageId),
      ),
    )
}

function resolveArtifactMimeType(
  kind: ArtifactKind,
  mimeType: string,
  fileName: string,
): ArtifactMimeType {
  const expected = ARTIFACT_MIME_TYPE_BY_KIND[kind]
  if (mimeType === expected) return expected
  if (
    !isNativeDocumentKind(kind) &&
    !isDesignCanvasKind(kind) &&
    fileName.toLowerCase().endsWith('.md') &&
    mimeType === 'text/markdown'
  ) {
    return 'text/markdown'
  }
  if (
    !isNativeDocumentKind(kind) &&
    !isDesignCanvasKind(kind) &&
    fileName.toLowerCase().endsWith('.md')
  ) {
    return 'text/markdown'
  }
  throw new AppError('Artifact content is unavailable.', 500, 'ERR-013')
}

function requireTimestamp(value: Date | null): Date {
  if (!value) {
    throw new AppError('Artifact metadata is unavailable.', 500, 'ERR-013')
  }
  return value
}

function safeDesignMeta(raw: DesignMeta | null): DesignMeta | undefined {
  if (!raw) return undefined
  const parsed = designMetaSchema.safeParse(raw)
  return parsed.success ? parsed.data : undefined
}

function safeLayoutState(
  raw: DesignCanvasLayoutState | null,
): DesignCanvasLayoutState | null {
  if (!raw) return null
  const parsed = designCanvasLayoutStateSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

function toVersionDescriptor(
  row: OwnedArtifactVersionRow,
): ArtifactVersionDescriptor {
  const designMeta = safeDesignMeta(row.designMeta)
  return {
    versionId: row.versionId,
    attachmentId: row.attachmentId,
    generationId: row.generationId,
    title: row.versionTitle,
    fileName: row.fileName,
    fileSize: row.fileSize,
    mimeType: resolveArtifactMimeType(
      row.artifactKind,
      row.mimeType,
      row.fileName,
    ),
    version: row.version,
    modelId: row.modelId,
    routerModelId: row.routerModelId,
    sourceVersionId: row.sourceVersionId,
    changeSummary: row.changeSummary,
    createdAt: requireTimestamp(row.versionCreatedAt),
    ...(designMeta ? { designMeta } : {}),
  }
}

function toSummary(
  rows: OwnedArtifactVersionRow[],
  current: OwnedArtifactVersionRow,
): ArtifactSummary {
  const designMeta = safeDesignMeta(current.designMeta)
  return {
    artifactId: current.artifactId,
    kind: current.artifactKind,
    title: current.artifactTitle,
    attachmentId: current.attachmentId,
    fileName: current.fileName,
    fileSize: current.fileSize,
    mimeType: resolveArtifactMimeType(
      current.artifactKind,
      current.mimeType,
      current.fileName,
    ),
    modelId: current.modelId,
    routerModelId: current.routerModelId,
    currentVersionId: current.versionId,
    currentVersion: current.version,
    versionCount: rows.length,
    updatedAt: requireTimestamp(current.artifactUpdatedAt),
    ...(designMeta ? { designMeta } : {}),
  }
}

function currentVersionRow(
  rows: OwnedArtifactVersionRow[],
): OwnedArtifactVersionRow {
  const current = rows.find((row) => row.currentVersionId === row.versionId)
  if (!current) {
    throw new AppError('Artifact metadata is unavailable.', 500, 'ERR-013')
  }
  return current
}

export async function getOwnedArtifactVersion({
  userId,
  artifactId,
  versionId,
}: {
  userId: string
  artifactId: string
  versionId: string
}): Promise<OwnedArtifactVersionSource> {
  const [row] = await ownedArtifactVersionQuery(userId).where(
    and(
      eq(artifacts.userId, userId),
      eq(artifacts.id, artifactId),
      eq(artifactVersions.id, versionId),
    ),
  )
  if (!row) throw new AppError('Artifact version not found.', 404, 'ERR-003')

  return {
    artifactId: row.artifactId,
    versionId: row.versionId,
    conversationId: row.conversationId,
    attachmentId: row.attachmentId,
    generationId: row.generationId,
    messageId: row.messageId,
    kind: row.artifactKind,
    title: row.versionTitle,
    version: row.version,
    fileName: row.fileName,
    fileSize: row.fileSize,
    mimeType: resolveArtifactMimeType(
      row.artifactKind,
      row.mimeType,
      row.fileName,
    ),
    modelId: row.modelId,
    routerModelId: row.routerModelId,
    contentSha256: row.contentSha256,
    sourceSpec: row.sourceSpec,
    designMeta: safeDesignMeta(row.designMeta) ?? null,
    locator: { bucket: row.r2Bucket, key: row.r2Key },
  }
}

export async function listConversationArtifactSummaries({
  userId,
  conversationId,
}: {
  userId: string
  conversationId: string
}): Promise<ArtifactSummary[]> {
  const [conversation] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      and(
        eq(conversations.id, conversationId),
        eq(conversations.userId, userId),
      ),
    )
    .limit(1)
  if (!conversation) throw new AppError('Forbidden', 403, 'ERR-003')

  const rows = await ownedArtifactVersionQuery(userId)
    .where(
      and(
        eq(artifacts.userId, userId),
        eq(artifacts.conversationId, conversationId),
      ),
    )
    .orderBy(desc(artifacts.updatedAt), desc(artifactVersions.version))

  const rowsByArtifact = new Map<string, OwnedArtifactVersionRow[]>()
  for (const row of rows) {
    const group = rowsByArtifact.get(row.artifactId)
    if (group) group.push(row)
    else rowsByArtifact.set(row.artifactId, [row])
  }

  return Array.from(rowsByArtifact.values(), (artifactRows) =>
    toSummary(artifactRows, currentVersionRow(artifactRows)),
  )
}

export type ConversationDocumentSpec = {
  artifactId: string
  versionId: string
  sourceSpec: DocumentSpec | null
}

export async function listConversationDocumentSpecs({
  userId,
  conversationId,
}: {
  userId: string
  conversationId: string
}): Promise<ConversationDocumentSpec[]> {
  const [conversation] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      and(
        eq(conversations.id, conversationId),
        eq(conversations.userId, userId),
      ),
    )
    .limit(1)
  if (!conversation) throw new AppError('Forbidden', 403, 'ERR-003')

  const rows = await db
    .select({
      artifactId: artifacts.id,
      versionId: artifactVersions.id,
      sourceSpec: artifactVersions.sourceSpec,
    })
    .from(artifacts)
    .innerJoin(
      conversations,
      and(
        eq(conversations.id, artifacts.conversationId),
        eq(conversations.userId, artifacts.userId),
        eq(conversations.userId, userId),
      ),
    )
    .innerJoin(
      artifactVersions,
      and(
        eq(artifactVersions.id, artifacts.currentVersionId),
        eq(artifactVersions.artifactId, artifacts.id),
        eq(artifactVersions.conversationId, artifacts.conversationId),
      ),
    )
    .where(
      and(
        eq(artifacts.userId, userId),
        eq(artifacts.conversationId, conversationId),
        inArray(artifacts.kind, [...NATIVE_DOCUMENT_KINDS]),
      ),
    )
    .orderBy(desc(artifacts.updatedAt))

  return rows
}

export async function getOwnedArtifact({
  userId,
  artifactId,
}: {
  userId: string
  artifactId: string
}): Promise<ArtifactDetail> {
  const rows = await ownedArtifactVersionQuery(userId)
    .where(and(eq(artifacts.userId, userId), eq(artifacts.id, artifactId)))
    .orderBy(desc(artifactVersions.version))
  if (rows.length === 0)
    throw new AppError('Artifact not found.', 404, 'ERR-003')

  const current = currentVersionRow(rows)
  const layoutState = safeLayoutState(current.layoutState)
  return {
    ...toSummary(rows, current),
    createdAt: requireTimestamp(current.artifactCreatedAt),
    versions: rows.map(toVersionDescriptor),
    ...(layoutState ? { layoutState } : {}),
  }
}

export async function updateOwnedDesignCanvasLayout({
  userId,
  artifactId,
  patch,
}: {
  userId: string
  artifactId: string
  patch: DesignCanvasLayoutPatch
}): Promise<DesignCanvasLayoutState> {
  return db.transaction(async (tx) => {
    const [artifact] = await tx
      .select({
        id: artifacts.id,
        userId: artifacts.userId,
        kind: artifacts.kind,
        layoutState: artifacts.layoutState,
      })
      .from(artifacts)
      .where(and(eq(artifacts.id, artifactId), eq(artifacts.userId, userId)))
      .for('update')
    if (!artifact) {
      throw new AppError('Artifact not found.', 404, 'ERR-003')
    }
    if (!isDesignCanvasKind(artifact.kind)) {
      throw new AppError(
        'Layout updates apply only to Design Canvas artifacts.',
        400,
        'ERR-003',
      )
    }

    const versionRows = await tx
      .select({ designMeta: artifactVersions.designMeta })
      .from(artifactVersions)
      .where(eq(artifactVersions.artifactId, artifactId))
    const allowedFrameIds = new Set<string>()
    for (const row of versionRows) {
      const meta = safeDesignMeta(row.designMeta)
      if (!meta) continue
      for (const frameId of meta.frameIds) {
        allowedFrameIds.add(frameId)
      }
    }

    const nextLayout = mergeDesignLayoutState(
      safeLayoutState(artifact.layoutState),
      patch,
      allowedFrameIds.size > 0 ? allowedFrameIds : undefined,
    )
    const validated = designCanvasLayoutStateSchema.parse(nextLayout)

    await tx
      .update(artifacts)
      .set({ layoutState: validated })
      .where(and(eq(artifacts.id, artifactId), eq(artifacts.userId, userId)))

    return validated
  })
}
