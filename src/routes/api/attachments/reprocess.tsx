import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { boundedRequestBody } from '@/lib/security/request-body'
import { logServerFailure } from '@/lib/utils/server-log'
import { reprocessAttachmentCore } from '@/server/functions/files'

export const Route = createFileRoute('/api/attachments/reprocess')({
  server: {
    handlers: {
      POST: async ({ request }: { request: Request }) => {
        try {
          const body = await boundedRequestBody(request, 4096)
            .json()
            .catch(() => null)
          const parsed = z.object({ id: z.uuid() }).safeParse(body)
          if (!parsed.success) {
            return new Response(JSON.stringify({ message: 'id required' }), {
              status: 400,
              headers: { 'Content-Type': 'application/json' },
            })
          }
          const result = await reprocessAttachmentCore({
            data: parsed.data,
            request,
          })
          return new Response(JSON.stringify(result), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        } catch (e) {
          const err = e as Error & {
            status?: number
            code?: string
            retryAfterSeconds?: number
          }
          const status = err.status ?? 500
          const message =
            status < 500
              ? err.message
              : 'Terjadi kesalahan pada server. Silakan coba lagi nanti.'
          const code = status < 500 ? err.code : 'ERR-000'
          if (status >= 500) {
            logServerFailure('attachment.reprocess_request_failed')
          }
          return new Response(JSON.stringify({ message, code, status }), {
            status,
            headers: {
              'Content-Type': 'application/json',
              ...(err.retryAfterSeconds
                ? { 'Retry-After': String(err.retryAfterSeconds) }
                : {}),
            },
          })
        }
      },
    },
  },
})
