/**
 * Server-only Mayar verification and webhook processing.
 * Mayar sends no signed webhook, so a notification is only a trigger:
 * benefits are granted after an authenticated API verification.
 * NEVER import from client code.
 */
import { and, eq, inArray, or } from 'drizzle-orm'
import { db } from '../../lib/db/index'
import { payments } from '../../lib/db/schema'
import {
  getMayarPaymentRequest,
  getMayarTransaction,
} from '../../lib/mayar/client'
import { mayarWebhookSchema } from '../../lib/mayar/schemas'
import {
  mapMayarPaymentRequestStatus,
  mapMayarTransactionStatus,
} from '../../lib/mayar/status'
import { isTerminalPaymentStatus } from '../../lib/payments/status'
import { throwZonaError, ZonaApiError } from '../../lib/utils/errors'
import { logServerFailure } from '../../lib/utils/server-log'
import { type PaymentRow, settlePaymentIfPending } from './payment-settlement'

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/payment-mayar.ts is server-only')
}

async function loadRow(orderId: string): Promise<PaymentRow | undefined> {
  const rows = await db
    .select()
    .from(payments)
    .where(eq(payments.orderId, orderId))
  return rows[0]
}

function readOrderId(
  extraData: Record<string, unknown> | null | undefined,
): string | null {
  const value = extraData?.orderId
  return typeof value === 'string' && value.length > 0 ? value : null
}

function paidAt(updatedAt?: number): Date {
  if (updatedAt === undefined) return new Date()
  const date = new Date(updatedAt)
  return Number.isNaN(date.getTime()) ? new Date() : date
}

/** Provider-driven terminal state; never overwrites a settled row. */
async function markTerminal(
  orderId: string,
  status: 'expired' | 'cancelled' | 'failed',
): Promise<void> {
  await db
    .update(payments)
    .set({ status })
    .where(
      and(
        eq(payments.orderId, orderId),
        inArray(payments.status, ['creating', 'pending']),
      ),
    )
}

export interface MayarVerification {
  row: PaymentRow
  settlement: { creditsGranted: number; balanceAfter: number } | null
}

/**
 * Confirms a Mayar payment against the authenticated API before any grant.
 * A paid transaction must match the stored amount and order identity.
 */
export async function verifyMayarPayment(
  row: PaymentRow,
  options: { signal?: AbortSignal; providerEventId?: string } = {},
): Promise<MayarVerification> {
  if (row.provider !== 'mayar' || isTerminalPaymentStatus(row.status)) {
    return { row, settlement: null }
  }

  if (row.providerTransactionId) {
    const transaction = await getMayarTransaction(
      row.providerTransactionId,
      options.signal,
    )
    if (transaction.id !== row.providerTransactionId) throwZonaError('ERR-021')
    if (transaction.amount !== row.amountIdr) throwZonaError('ERR-021')
    const orderId = readOrderId(transaction.extraData)
    if (orderId !== null && orderId !== row.orderId) throwZonaError('ERR-021')

    const mapped = mapMayarTransactionStatus(transaction.status)
    if (mapped === 'paid') {
      const settlement = await settlePaymentIfPending({
        orderId: row.orderId,
        providerTransactionId: transaction.id,
        providerEventId: options.providerEventId,
        paymentType: transaction.paymentMethod ?? undefined,
        settledAt: paidAt(transaction.updatedAt),
      })
      return { row: (await loadRow(row.orderId)) ?? row, settlement }
    }
    if (mapped === 'expired') {
      await markTerminal(row.orderId, 'expired')
      return { row: (await loadRow(row.orderId)) ?? row, settlement: null }
    }
    // One provider read per verification: the payment request is only needed
    // when no transaction identity is stored (shared 50 req/min API quota).
    return { row: (await loadRow(row.orderId)) ?? row, settlement: null }
  }

  if (row.providerPaymentId) {
    const request = await getMayarPaymentRequest(
      row.providerPaymentId,
      options.signal,
    )
    if (request.id !== row.providerPaymentId) throwZonaError('ERR-021')
    if (request.amount !== row.amountIdr) throwZonaError('ERR-021')
    const mapped = mapMayarPaymentRequestStatus(request.status)
    if (mapped === 'paid') {
      const settlement = await settlePaymentIfPending({
        orderId: row.orderId,
        providerEventId: options.providerEventId,
        settledAt: new Date(),
      })
      return { row: (await loadRow(row.orderId)) ?? row, settlement }
    }
    if (mapped === 'cancelled') {
      await markTerminal(row.orderId, 'cancelled')
    }
  }

  return { row: (await loadRow(row.orderId)) ?? row, settlement: null }
}

export type MayarWebhookResult =
  | 'settled'
  | 'ignored'
  | 'invalid'
  | 'unavailable'

/**
 * Handles a Mayar notification. The payload is untrusted: it only locates the
 * stored payment, and verifyMayarPayment decides whether anything is granted.
 * The identity field is not formally documented (the field table lists
 * `data.id` as the webhook id while delivery examples show a transaction id),
 * so both values are tried against the stored transaction and payment ids.
 */
export async function handleMayarWebhook(
  payload: unknown,
  signal: AbortSignal,
): Promise<MayarWebhookResult> {
  const parsed = mayarWebhookSchema.safeParse(payload)
  if (!parsed.success) return 'invalid'
  if (parsed.data.event !== 'payment.received') return 'ignored'

  const data = parsed.data.data
  const candidates = [data.transactionId, data.id].filter(
    (value): value is string =>
      typeof value === 'string' && value.length > 0 && value.length <= 64,
  )

  for (const candidate of candidates) {
    const rows = await db
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.provider, 'mayar'),
          or(
            eq(payments.providerTransactionId, candidate),
            eq(payments.providerPaymentId, candidate),
          ),
        ),
      )
      .limit(1)
    const row = rows[0]
    if (!row) continue
    if (isTerminalPaymentStatus(row.status)) return 'ignored'

    try {
      const result = await verifyMayarPayment(row, { signal })
      return result.settlement ? 'settled' : 'ignored'
    } catch (error) {
      if (error instanceof ZonaApiError && error.code === 'ERR-021') {
        logServerFailure('payment.mayar_verification_mismatch', row.orderId)
        return 'invalid'
      }
      logServerFailure('payment.mayar_webhook_failed')
      return 'unavailable'
    }
  }

  return 'ignored'
}
