import { createFileRoute } from '@tanstack/react-router'
import { boundedRequestBody } from '@/lib/security/request-body'
import { AppError } from '@/lib/utils/errors'
import { logServerFailure } from '@/lib/utils/server-log'
import { handleMidtransNotification } from '@/server/core/payments'

export async function midtransWebhook(request: Request): Promise<Response> {
  let payload: unknown
  try {
    payload = await boundedRequestBody(request, 32_768).json()
  } catch (error) {
    return Response.json(
      { status: 'invalid' },
      { status: error instanceof AppError ? error.status : 400 },
    )
  }

  try {
    await handleMidtransNotification(
      payload,
      AbortSignal.any([request.signal, AbortSignal.timeout(5_000)]),
    )
    return Response.json({ status: 'ok' })
  } catch (error) {
    const status = error instanceof AppError ? error.status : 503
    logServerFailure('payment.notification_failed', `http_${status}`)
    return Response.json({ status: 'error' }, { status })
  }
}

export const Route = createFileRoute('/api/payments/midtrans/webhook')({
  server: { handlers: { POST: ({ request }) => midtransWebhook(request) } },
})
