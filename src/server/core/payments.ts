/**
 * Server-only payment settlement primitive.
 * NEVER import from client code.
 */
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { getCreditBalance } from '../../lib/ai/credits'
import { checkUserNotBanned } from '../../lib/auth/admin-guard'
import { getAuthSession } from '../../lib/auth/session'
import { db } from '../../lib/db/index'
import { creditTransactions, payments, users } from '../../lib/db/schema'
import { env } from '../../lib/env.server'
import {
  createSnapTransaction,
  getTransactionStatus,
} from '../../lib/midtrans/client'
import { generateOrderId } from '../../lib/midtrans/order-id'
import { verifyStatusSignature } from '../../lib/midtrans/signature'
import {
  type InternalPaymentStatus,
  mapMidtransStatus,
  midtransNotificationSchema,
} from '../../lib/midtrans/status-schema'
import {
  isBillingPeriod,
  isPlanId,
  isPurchasablePlan,
  type PlanId,
  type PurchasablePlanId,
  resolvePurchase,
} from '../../lib/pricing/plans'
import { enforceRateLimit } from '../../lib/security/rate-limit'
import {
  PAYMENT_RECONCILE_MAX_ROWS,
  RATE_LIMIT_PAYMENT_PER_MINUTE,
  RATE_LIMIT_PAYMENT_STATUS_PER_MINUTE,
  RATE_LIMIT_WINDOW_MS,
} from '../../lib/utils/constants'
import { AppError, throwZonaError, ZonaApiError } from '../../lib/utils/errors'
import { logServerFailure } from '../../lib/utils/server-log'

export async function settlePaymentIfPending(params: {
  orderId: string
  midtransTransactionId?: string
  paymentType?: string
  settledAt: Date
}): Promise<{ creditsGranted: number; balanceAfter: number } | null> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(payments)
      .set({
        status: 'paid',
        settledAt: params.settledAt,
        midtransTransactionId: params.midtransTransactionId,
        paymentType: params.paymentType,
      })
      .where(
        and(
          eq(payments.orderId, params.orderId),
          inArray(payments.status, ['creating', 'pending']),
        ),
      )
      .returning()
    const settled = updated[0]
    if (settled === undefined) return null
    const balances = await tx
      .update(users)
      .set({
        credits: sql`${users.credits} + ${settled.creditsGranted}`,
        planId: sql`CASE
          WHEN ${users.planId} = 'ultra' OR ${settled.planId} = 'ultra' THEN 'ultra'
          WHEN ${users.planId} = 'pro' OR ${settled.planId} = 'pro' THEN 'pro'
          ELSE 'free'
        END`,
      })
      .where(eq(users.id, settled.userId))
      .returning({ credits: users.credits })
    const balanceAfter = balances[0]?.credits ?? 0
    await tx.insert(creditTransactions).values({
      userId: settled.userId,
      amount: settled.creditsGranted,
      type: 'purchase',
      balanceAfter,
      description: `Purchase ${settled.planId} ${settled.billingPeriod} (${settled.orderId})`,
    })
    return { creditsGranted: settled.creditsGranted, balanceAfter }
  })
}

const createPaymentInput = z.object({
  planId: z.string(),
  billingPeriod: z.string(),
})
const paymentStatusInput = z.object({ orderId: z.string().min(1) })

const TERMINAL_STATUSES: readonly string[] = [
  'paid',
  'failed',
  'cancelled',
  'expired',
]

type PaymentRow = typeof payments.$inferSelect

async function loadRow(orderId: string): Promise<PaymentRow | undefined> {
  const rows = await db
    .select()
    .from(payments)
    .where(eq(payments.orderId, orderId))
  return rows[0]
}

function grossAmountRepresentsIdr(raw: string, amountIdr: number): boolean {
  return /^\d+(?:\.0{1,2})?$/.test(raw) && Number(raw) === amountIdr
}

function signatureSecret() {
  return (
    env.MIDTRANS_SIGNATURE_SECRET_KEY ??
    (env.NODE_ENV === 'production' || env.MIDTRANS_IS_PRODUCTION === 'true'
      ? undefined
      : env.MIDTRANS_SERVER_KEY)
  )
}

export async function createPaymentCore(params: {
  request: Request
  data: { planId: string; billingPeriod: string }
}): Promise<{
  orderId: string
  snapToken: string
  clientKey: string
  isProduction: boolean
  amountIdr: number
  creditsGranted: number
}> {
  const session = await getAuthSession(params.request)
  checkUserNotBanned(session.user)
  const clientKey = env.MIDTRANS_CLIENT_KEY
  if (
    env.PAYMENTS_ENABLED !== 'true' ||
    !clientKey ||
    !env.MIDTRANS_SERVER_KEY
  ) {
    throw new ZonaApiError(
      'Pembelian kredit sedang tidak tersedia.',
      'ERR-020',
      503,
      false,
    )
  }
  enforceRateLimit({
    key: `payment:create:${session.user.id}`,
    limit: RATE_LIMIT_PAYMENT_PER_MINUTE,
    windowMs: RATE_LIMIT_WINDOW_MS,
  })
  const input = createPaymentInput.parse(params.data)
  if (
    !isPurchasablePlan(input.planId) ||
    !isBillingPeriod(input.billingPeriod)
  ) {
    throw new AppError('Invalid plan or billing period', 400)
  }
  const resolved = resolvePurchase(input.planId, input.billingPeriod)
  const orderId = generateOrderId(input.planId)
  const inserted = await db
    .insert(payments)
    .values({
      userId: session.user.id,
      planId: resolved.planId,
      billingPeriod: resolved.billingPeriod,
      amountIdr: resolved.amountIdr,
      creditsGranted: resolved.creditsGranted,
      status: 'creating',
      orderId,
    })
    .returning()
  const row = inserted[0]
  if (row === undefined) {
    throw new AppError('Failed to create payment', 500)
  }
  try {
    const snap = await createSnapTransaction({
      orderId,
      grossAmount: resolved.amountIdr,
    })
    await db
      .update(payments)
      .set({ status: 'pending', snapToken: snap.token })
      .where(and(eq(payments.id, row.id), eq(payments.status, 'creating')))
    return {
      orderId,
      snapToken: snap.token,
      clientKey,
      isProduction: env.MIDTRANS_IS_PRODUCTION === 'true',
      amountIdr: resolved.amountIdr,
      creditsGranted: resolved.creditsGranted,
    }
  } catch (error) {
    logServerFailure('payment.checkout_failed')
    await db
      .update(payments)
      .set({ status: 'failed' })
      .where(and(eq(payments.id, row.id), eq(payments.status, 'creating')))
    throw error
  }
}

async function applyMidtransStatus(
  row: PaymentRow,
  signal?: AbortSignal,
): Promise<{
  row: PaymentRow
  settlement: { creditsGranted: number; balanceAfter: number } | null
}> {
  const status = signal
    ? await getTransactionStatus(row.orderId, signal)
    : await getTransactionStatus(row.orderId)
  const secret = signatureSecret()
  if (!secret) throwZonaError('ERR-021')
  const signatureValid = await verifyStatusSignature({
    orderId: status.order_id,
    statusCode: status.status_code,
    grossAmountRaw: status.gross_amount,
    serverKey: secret,
    signatureKey: status.signature_key,
  })
  if (!signatureValid) throwZonaError('ERR-021')
  if (status.order_id !== row.orderId) throwZonaError('ERR-021')
  if (!grossAmountRepresentsIdr(status.gross_amount, row.amountIdr)) {
    throwZonaError('ERR-021')
  }
  if (status.currency !== undefined && status.currency !== 'IDR') {
    throwZonaError('ERR-021')
  }
  let mapped: InternalPaymentStatus
  try {
    mapped = mapMidtransStatus(status)
  } catch {
    return { row, settlement: null }
  }
  if (mapped === 'paid') {
    if (status.status_code !== '200') throwZonaError('ERR-021')
    if (status.fraud_status && status.fraud_status !== 'accept') {
      return { row, settlement: null }
    }
    const providerTime = status.settlement_time
      ? new Date(`${status.settlement_time.replace(' ', 'T')}+07:00`)
      : new Date()
    const settlement = await settlePaymentIfPending({
      orderId: row.orderId,
      midtransTransactionId: status.transaction_id,
      paymentType: status.payment_type,
      settledAt: Number.isNaN(providerTime.getTime())
        ? new Date()
        : providerTime,
    })
    const fresh = (await loadRow(row.orderId)) ?? row
    return { row: fresh, settlement }
  }
  if (mapped === 'pending')
    return { row: (await loadRow(row.orderId)) ?? row, settlement: null }
  const updated = await db
    .update(payments)
    .set({ status: mapped })
    .where(
      and(
        eq(payments.orderId, row.orderId),
        inArray(payments.status, ['creating', 'pending']),
      ),
    )
    .returning()
  return {
    row: updated[0] ?? (await loadRow(row.orderId)) ?? row,
    settlement: null,
  }
}

export async function handleMidtransNotification(
  input: unknown,
  signal: AbortSignal,
): Promise<void> {
  const notification = midtransNotificationSchema.safeParse(input)
  if (!notification.success) throw new AppError('Invalid notification', 400)
  const payload = notification.data
  const secret = signatureSecret()
  if (!secret || !env.MIDTRANS_SERVER_KEY)
    throw new AppError('Payment verification unavailable', 503)
  if (
    !(await verifyStatusSignature({
      orderId: payload.order_id,
      statusCode: payload.status_code,
      grossAmountRaw: payload.gross_amount,
      serverKey: secret,
      signatureKey: payload.signature_key,
    }))
  )
    throw new AppError('Invalid notification', 403)

  const row = await loadRow(payload.order_id)
  if (!row) throw new AppError('Unknown payment', 404)
  if (
    !grossAmountRepresentsIdr(payload.gross_amount, row.amountIdr) ||
    (payload.currency !== undefined && payload.currency !== 'IDR')
  ) {
    throw new AppError('Invalid notification', 400)
  }
  if (TERMINAL_STATUSES.includes(row.status)) return
  await applyMidtransStatus(row, signal)
}

export async function getPaymentStatusCore(params: {
  request: Request
  data: { orderId: string }
}): Promise<{
  status: string
  creditsGranted?: number
  balanceAfter?: number
  paymentType?: string
}> {
  const session = await getAuthSession(params.request)
  enforceRateLimit({
    key: `payment:status:${session.user.id}`,
    limit: RATE_LIMIT_PAYMENT_STATUS_PER_MINUTE,
    windowMs: RATE_LIMIT_WINDOW_MS,
  })
  const input = paymentStatusInput.parse(params.data)
  const row = await loadRow(input.orderId)
  if (!row || row.userId !== session.user.id) {
    throw new AppError('Payment not found', 404)
  }
  if (TERMINAL_STATUSES.includes(row.status)) {
    return { status: row.status }
  }
  if (!env.MIDTRANS_SERVER_KEY) return { status: row.status }
  try {
    const applied = await applyMidtransStatus(row)
    if (applied.settlement) {
      return {
        status: 'paid',
        creditsGranted: applied.settlement.creditsGranted,
        balanceAfter: applied.settlement.balanceAfter,
        paymentType: applied.row.paymentType ?? undefined,
      }
    }
    return { status: applied.row.status }
  } catch (error) {
    logServerFailure('payment.status_failed')
    if (error instanceof ZonaApiError && error.code === 'ERR-021') throw error
    return { status: row.status }
  }
}

export async function reconcilePendingPaymentsCore(params: {
  request: Request
}): Promise<{ reconciled: number }> {
  const session = await getAuthSession(params.request)
  if (!env.MIDTRANS_SERVER_KEY) return { reconciled: 0 }
  const pending = await db
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.userId, session.user.id),
        inArray(payments.status, ['creating', 'pending']),
      ),
    )
    .orderBy(desc(payments.createdAt))
    .limit(PAYMENT_RECONCILE_MAX_ROWS)
  let reconciled = 0
  for (const row of pending) {
    try {
      const before = row.status
      const applied = await applyMidtransStatus(row)
      if (applied.row.status !== before) reconciled += 1
    } catch {
      logServerFailure('payment.reconciliation_failed')
    }
  }
  return { reconciled }
}

export async function getPaymentHistoryCore(request: Request) {
  const session = await getAuthSession(request)
  return db
    .select({
      orderId: payments.orderId,
      planId: payments.planId,
      status: payments.status,
      amountIdr: payments.amountIdr,
      creditsGranted: payments.creditsGranted,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .where(eq(payments.userId, session.user.id))
    .orderBy(desc(payments.createdAt))
    .limit(25)
}

export async function getPricingSummaryCore(params: {
  request: Request
}): Promise<{ balance: number; activePlanId: 'free' | PurchasablePlanId }> {
  const session = await getAuthSession(params.request)
  await reconcilePendingPaymentsCore(params)
  const balance = await getCreditBalance(session.user.id)
  const [account] = await db
    .select({ planId: users.planId })
    .from(users)
    .where(eq(users.id, session.user.id))
  const stored: string = account?.planId ?? ''
  const activePlanId: PlanId = isPlanId(stored) ? stored : 'free'
  return { balance, activePlanId }
}
