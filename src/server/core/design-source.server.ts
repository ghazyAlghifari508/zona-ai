import '@tanstack/react-start/server-only'
import { checkUserNotBanned } from '../../lib/auth/admin-guard'
import { getAuthSession } from '../../lib/auth/session'
import {
  buildDesignArtifactFileName,
  buildDesignMeta,
  DESIGN_CANVAS_MIME_TYPE,
  designCanvasDocumentSchema,
  type SaveDesignSourceInput,
} from '../../lib/design/contracts'
import {
  applySourceEdits,
  validateDesignDocument,
} from '../../lib/design/mutations'
import { enforceRateLimit } from '../../lib/security/rate-limit'
import { AppError } from '../../lib/utils/errors'
import { finalizeArtifactVersion } from './artifact-finalization'
import {
  getOwnedArtifact,
  getOwnedArtifactVersion,
} from './artifact-repository'
import { readArtifactVersionContentCore } from './artifact-workspace'

export async function saveDesignSourceCore({
  data,
  request,
}: {
  data: SaveDesignSourceInput
  request: Request
}) {
  const session = await getAuthSession(request)
  checkUserNotBanned(session.user)
  const userId = session.user.id
  enforceRateLimit({
    key: `design-source:${userId}`,
    limit: 20,
    windowMs: 60_000,
  })
  const source = await getOwnedArtifactVersion({
    userId,
    artifactId: data.artifactId,
    versionId: data.versionId,
  })
  const detail = await getOwnedArtifact({ userId, artifactId: data.artifactId })
  if (source.kind !== 'design-canvas')
    throw new AppError('Invalid design artifact.', 400, 'ERR-003')
  if (
    detail.currentVersionId !== data.expectedCurrentVersionId ||
    (data.edits && data.versionId !== detail.currentVersionId)
  ) {
    throw new AppError(
      'Design changed. Review the latest version before saving.',
      409,
      'ERR-003',
    )
  }
  const { bytes } = await readArtifactVersionContentCore({
    userId,
    artifactId: data.artifactId,
    versionId: data.versionId,
  })
  let document: ReturnType<typeof validateDesignDocument>
  try {
    const base = designCanvasDocumentSchema.parse(
      JSON.parse(new TextDecoder().decode(bytes)),
    )
    document = data.edits
      ? applySourceEdits(base, data.edits)
      : validateDesignDocument(base)
  } catch (error) {
    throw new AppError(
      error instanceof Error ? error.message : 'Invalid design source.',
      400,
      'ERR-003',
    )
  }
  if (
    data.versionId === detail.currentVersionId &&
    (!data.edits ||
      JSON.stringify(document) === new TextDecoder().decode(bytes))
  ) {
    return detail
  }
  await finalizeArtifactVersion({
    finalizationMode: 'manual',
    userId,
    conversationId: source.conversationId,
    messageId: source.messageId,
    generationId: source.generationId,
    artifactId: data.artifactId,
    sourceArtifactId: data.artifactId,
    sourceVersionId: data.versionId,
    expectedCurrentVersionId: data.expectedCurrentVersionId,
    kind: 'design-canvas',
    title: document.title,
    modelId: source.modelId,
    routerModelId: source.routerModelId,
    fileName: buildDesignArtifactFileName(document.title),
    mimeType: DESIGN_CANVAS_MIME_TYPE,
    bytes: new TextEncoder().encode(JSON.stringify(document)),
    designMeta: buildDesignMeta(document),
    summary: 'Manual source revision',
    usage: null,
    timing: { latencyMs: 0, timeToFirstTokenMs: null },
  })
  return getOwnedArtifact({ userId, artifactId: data.artifactId })
}
