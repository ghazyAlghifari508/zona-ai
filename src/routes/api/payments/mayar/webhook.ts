import { createFileRoute } from '@tanstack/react-router'
import { boundedRequestBody } from '@/lib/security/request-body'
import { AppError } from '@/lib/utils/errors'
import { logServerFailure } from '@/lib/utils/server-log'
import { handleMayarWebhook } from '@/server/core/payment-mayar'

export async function mayarWebhook(request: Request): Promise<Response> {
  let payload: unknown
  try {
    payload = await boundedRequestBody(request, 32_768).json()
  } catch (error) {
    return Response.json(
      { status: 'invalid' },
      { status: error instanceof AppError ? error.status : 400 },
    )
  }

  const result = await handleMayarWebhook(
    payload,
    AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]),
  )
  if (result === 'invalid') {
    return Response.json({ status: 'invalid' }, { status: 400 })
  }
  if (result === 'unavailable') {
    logServerFailure('payment.mayar_notification_failed', 'http_503')
    return Response.json({ status: 'retry' }, { status: 503 })
  }
  return Response.json({ status: result })
}

export const Route = createFileRoute('/api/payments/mayar/webhook')({
  server: { handlers: { POST: ({ request }) => mayarWebhook(request) } },
})
