import { createFileRoute } from '@tanstack/react-router'
import {
  artifactIdSchema,
  artifactVersionIdSchema,
} from '@/lib/artifacts/contracts'
import { getAuthSession } from '@/lib/auth/session'
import {
  buildDocxPreview,
  buildXlsxPreview,
  type NativeDocumentPreviewData,
} from '@/lib/documents/preview'
import { AppError } from '@/lib/utils/errors'
import { readArtifactVersionContentCore } from '@/server/core/artifact-workspace'

type PreviewRouteInput = {
  request: Request
  params: { artifactId: string; versionId: string }
}

function errorResponse(error: unknown): Response {
  const appError =
    error instanceof AppError
      ? error
      : new AppError('Document preview is unavailable.', 500, 'ERR-013')
  return Response.json(
    {
      message: appError.message,
      code: appError.code,
      status: appError.status,
    },
    { status: appError.status },
  )
}

export async function getArtifactVersionPreviewRoute({
  request,
  params,
}: PreviewRouteInput): Promise<Response> {
  try {
    const parsedArtifactId = artifactIdSchema.safeParse(params.artifactId)
    const parsedVersionId = artifactVersionIdSchema.safeParse(params.versionId)
    if (!parsedArtifactId.success || !parsedVersionId.success) {
      throw new AppError('Invalid artifact version.', 400, 'ERR-003')
    }

    const session = await getAuthSession(request)
    const result = await readArtifactVersionContentCore({
      userId: session.user.id,
      artifactId: parsedArtifactId.data,
      versionId: parsedVersionId.data,
    })

    let payload: NativeDocumentPreviewData
    if (result.kind === 'pdf') {
      payload = {
        kind: 'pdf',
        fileName: result.fileName,
        fileSize: result.bytes.byteLength,
        url: `/api/artifacts/${parsedArtifactId.data}/versions/${parsedVersionId.data}`,
      }
    } else if (result.kind === 'docx') {
      payload = await buildDocxPreview(
        result.bytes,
        result.fileName,
        result.bytes.byteLength,
      )
    } else if (result.kind === 'xlsx') {
      payload = await buildXlsxPreview(
        result.bytes,
        result.fileName,
        result.bytes.byteLength,
      )
    } else {
      throw new AppError(
        'Preview endpoint supports PDF, DOCX, and XLSX only.',
        400,
        'ERR-003',
      )
    }

    return Response.json(payload, {
      status: 200,
      headers: {
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    return errorResponse(error)
  }
}

export const Route = createFileRoute(
  '/api/artifacts/$artifactId/versions/$versionId/preview',
)({
  server: {
    handlers: {
      GET: getArtifactVersionPreviewRoute,
    },
  },
})
