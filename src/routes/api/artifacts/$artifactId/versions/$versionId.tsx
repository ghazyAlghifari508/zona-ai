import { createFileRoute } from '@tanstack/react-router'
import {
  artifactIdSchema,
  artifactVersionIdSchema,
  DESIGN_CANVAS_MIME_TYPE,
  isDesignCanvasKind,
} from '@/lib/artifacts/contracts'
import { checkUserNotBanned } from '@/lib/auth/admin-guard'
import { getAuthSession } from '@/lib/auth/session'
import {
  buildDesignDownloadFileName,
  designCanvasDocumentSchema,
} from '@/lib/design/contracts'
import { finalizeFrameDocument } from '@/lib/design/frame-document'
import { buildDesignZipArchive } from '@/lib/design/zip'
import { AppError } from '@/lib/utils/errors'
import { readArtifactVersionContentCore } from '@/server/core/artifact-workspace'

type ArtifactVersionRouteInput = {
  request: Request
  params: { artifactId: string; versionId: string }
}

function errorResponse(error: unknown): Response {
  const appError =
    error instanceof AppError
      ? error
      : new AppError('Artifact content is unavailable.', 500, 'ERR-013')
  return Response.json(
    {
      message: appError.message,
      code: appError.code,
      status: appError.status,
    },
    { status: appError.status },
  )
}

function safeDownloadHeaders(input: {
  contentType: string
  fileName: string
  byteLength: number
  etag: string
  sandbox?: boolean
}): Headers {
  const safeAsciiName = input.fileName.replace(/["\r\n\\]/g, '_')
  const encodedName = encodeURIComponent(input.fileName)
  const headers = new Headers({
    'Content-Type': input.contentType,
    'Content-Disposition': `attachment; filename="${safeAsciiName}"; filename*=UTF-8''${encodedName}`,
    'Content-Length': String(input.byteLength),
    'Cache-Control': 'private, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
    ETag: input.etag,
  })
  if (input.sandbox) {
    headers.set('Content-Security-Policy', 'sandbox')
  }
  return headers
}

export async function getArtifactVersionRoute({
  request,
  params,
}: ArtifactVersionRouteInput): Promise<Response> {
  try {
    const parsedArtifactId = artifactIdSchema.safeParse(params.artifactId)
    const parsedVersionId = artifactVersionIdSchema.safeParse(params.versionId)
    if (!parsedArtifactId.success || !parsedVersionId.success) {
      throw new AppError('Invalid artifact version.', 400, 'ERR-003')
    }

    const session = await getAuthSession(request)
    checkUserNotBanned(session.user)
    const result = await readArtifactVersionContentCore({
      userId: session.user.id,
      artifactId: parsedArtifactId.data,
      versionId: parsedVersionId.data,
    })
    const url = new URL(request.url)
    const wantsDownload = url.searchParams.get('download') === '1'
    const etag = `"${result.contentSha256}"`

    if (isDesignCanvasKind(result.kind)) {
      if (!wantsDownload) {
        const headers = safeDownloadHeaders({
          contentType: `${DESIGN_CANVAS_MIME_TYPE}; charset=utf-8`,
          fileName: result.fileName,
          byteLength: result.bytes.byteLength,
          etag,
          sandbox: true,
        })
        if (request.headers.get('If-None-Match') === etag) {
          return new Response(null, { status: 304, headers })
        }
        return new Response(Uint8Array.from(result.bytes), {
          status: 200,
          headers,
        })
      }

      let rawJson: unknown
      try {
        rawJson = JSON.parse(new TextDecoder().decode(result.bytes))
      } catch {
        throw new AppError(
          'Design artifact content is invalid.',
          500,
          'ERR-013',
        )
      }
      const parsedDoc = designCanvasDocumentSchema.safeParse(rawJson)
      if (!parsedDoc.success) {
        throw new AppError(
          'Design artifact content is invalid.',
          500,
          'ERR-013',
        )
      }
      const doc = parsedDoc.data
      const downloadName = buildDesignDownloadFileName(
        doc.title,
        doc.frames.length,
      )
      if (doc.frames.length === 1) {
        const htmlBytes = new TextEncoder().encode(
          finalizeFrameDocument(doc.frames[0].html),
        )
        const headers = safeDownloadHeaders({
          contentType: 'text/html; charset=utf-8',
          fileName: downloadName,
          byteLength: htmlBytes.byteLength,
          etag: `"html-${result.contentSha256}"`,
          sandbox: true,
        })
        return new Response(htmlBytes, { status: 200, headers })
      }
      const zipBytes = buildDesignZipArchive(doc)
      const headers = safeDownloadHeaders({
        contentType: 'application/zip',
        fileName: downloadName,
        byteLength: zipBytes.byteLength,
        etag: `"zip-${result.contentSha256}"`,
      })
      return new Response(Uint8Array.from(zipBytes), { status: 200, headers })
    }

    const isBinaryOffice = result.kind === 'docx' || result.kind === 'xlsx'
    const disposition =
      wantsDownload || isBinaryOffice ? 'attachment' : 'inline'
    const safeAsciiName = result.fileName.replace(/["\r\n\\]/g, '_')
    const encodedName = encodeURIComponent(result.fileName)
    const contentType =
      result.mimeType === 'text/markdown'
        ? 'text/markdown; charset=utf-8'
        : result.mimeType
    const headers = new Headers({
      'Content-Type': contentType,
      'Content-Disposition': `${disposition}; filename="${safeAsciiName}"; filename*=UTF-8''${encodedName}`,
      'Content-Length': String(result.bytes.byteLength),
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      ETag: etag,
    })

    if (request.headers.get('If-None-Match') === etag) {
      return new Response(null, { status: 304, headers })
    }

    return new Response(Uint8Array.from(result.bytes), { status: 200, headers })
  } catch (error) {
    return errorResponse(error)
  }
}

export const Route = createFileRoute(
  '/api/artifacts/$artifactId/versions/$versionId',
)({
  server: {
    handlers: {
      GET: getArtifactVersionRoute,
    },
  },
})
