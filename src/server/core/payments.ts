/**
 * Server-only payment settlement primitive.
 * NEVER import from client code.
 */
import { and, desc, eq, gt, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { getCreditBalance } from '../../lib/ai/credits'
import { checkUserNotBanned } from '../../lib/auth/admin-guard'
import { getAuthSession } from '../../lib/auth/session'
import { db } from '../../lib/db/index'
import { payments, users } from '../../lib/db/schema'
import { env } from '../../lib/env.server'
import { createMayarCheckout } from '../../lib/mayar/client'
import {
  isMayarCheckoutEnabled,
  isMayarConfigured,
} from '../../lib/mayar/config'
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
import { isTerminalPaymentStatus } from '../../lib/payments/status'
import {
  CREDIT_PACKAGE_LABELS,
  creditPackageOf,
  getPlanById,
  isBillingPeriod,
  isPlanId,
  isPurchasablePlan,
  type PlanId,
  type PurchasablePlanId,
  type ResolvedPurchase,
  resolvePurchase,
} from '../../lib/pricing/plans'
import { enforceRateLimit } from '../../lib/security/rate-limit'
import {
  PAYMENT_CHECKOUT_TTL_MS,
  PAYMENT_RECONCILE_MAX_ROWS,
  RATE_LIMIT_PAYMENT_PER_MINUTE,
  RATE_LIMIT_PAYMENT_STATUS_PER_MINUTE,
  RATE_LIMIT_WINDOW_MS,
} from '../../lib/utils/constants'
import { AppError, throwZonaError, ZonaApiError } from '../../lib/utils/errors'
import { logServerFailure } from '../../lib/utils/server-log'
import { verifyMayarPayment } from './payment-mayar'
import { type PaymentRow, settlePaymentIfPending } from './payment-settlement'

export { settlePaymentIfPending } from './payment-settlement'

const createPaymentInput = z.object({
  planId: z.string(),
  billingPeriod: z.string(),
})
const paymentStatusInput = z.object({ orderId: z.string().min(1) })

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

export type PaymentCheckoutResult =
  | {
      provider: 'midtrans'
      orderId: string
      snapToken: string
      clientKey: string
      isProduction: boolean
      amountIdr: number
      creditsGranted: number
    }
  | {
      provider: 'mayar'
      orderId: string
      checkoutUrl: string
      amountIdr: number
      creditsGranted: number
    }

function checkoutUnavailable(): never {
  throw new ZonaApiError(
    'Pembelian kredit sedang tidak tersedia.',
    'ERR-020',
    503,
    false,
  )
}

/** The hosted checkout URL comes from the provider; only HTTPS is accepted. */
function safeCheckoutUrl(link: string): string {
  if (!URL.canParse(link)) checkoutUnavailable()
  const url = new URL(link)
  if (url.protocol !== 'https:') checkoutUnavailable()
  return url.toString()
}

async function createMidtransCheckout(params: {
  userId: string
  resolved: ResolvedPurchase
}): Promise<PaymentCheckoutResult> {
  const clientKey = env.MIDTRANS_CLIENT_KEY
  if (!clientKey || !env.MIDTRANS_SERVER_KEY) checkoutUnavailable()
  const { resolved, userId } = params
  const orderId = generateOrderId(resolved.planId)
  const inserted = await db
    .insert(payments)
    .values({
      userId,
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
      provider: 'midtrans',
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

/**
 * Creates a hosted Mayar payment request. An unexpired pending checkout for
 * the same purchase is reused so a double click or a retry after an ambiguous
 * failure does not create a second payable provider transaction.
 */
async function createMayarPaymentCheckout(params: {
  userId: string
  customer: { name?: string | null; email: string }
  resolved: ResolvedPurchase
}): Promise<PaymentCheckoutResult> {
  const { customer, resolved, userId } = params
  const now = new Date()
  const [reusable] = await db
    .select()
    .from(payments)
    .where(
      and(
        eq(payments.userId, userId),
        eq(payments.provider, 'mayar'),
        eq(payments.status, 'pending'),
        eq(payments.planId, resolved.planId),
        eq(payments.billingPeriod, resolved.billingPeriod),
        eq(payments.amountIdr, resolved.amountIdr),
        gt(payments.expiresAt, now),
      ),
    )
    .orderBy(desc(payments.createdAt))
    .limit(1)
  if (reusable?.checkoutUrl) {
    return {
      provider: 'mayar',
      orderId: reusable.orderId,
      checkoutUrl: reusable.checkoutUrl,
      amountIdr: reusable.amountIdr,
      creditsGranted: reusable.creditsGranted,
    }
  }

  const orderId = generateOrderId(resolved.planId)
  const expiresAt = new Date(now.getTime() + PAYMENT_CHECKOUT_TTL_MS)
  const inserted = await db
    .insert(payments)
    .values({
      userId,
      planId: resolved.planId,
      billingPeriod: resolved.billingPeriod,
      amountIdr: resolved.amountIdr,
      creditsGranted: resolved.creditsGranted,
      status: 'creating',
      orderId,
      provider: 'mayar',
      expiresAt,
    })
    .returning()
  const row = inserted[0]
  if (row === undefined) {
    throw new AppError('Failed to create payment', 500)
  }
  try {
    const checkout = await createMayarCheckout({
      amountIdr: resolved.amountIdr,
      customerName: customer.name?.trim() || 'Pelanggan ZonaLLM',
      customerEmail: customer.email,
      description: `ZonaLLM ${getPlanById(resolved.planId).name} · ${
        CREDIT_PACKAGE_LABELS[creditPackageOf(resolved.billingPeriod)]
      }`,
      redirectUrl: `${env.APP_URL}/payment/${orderId}`,
      expiredAt: expiresAt,
      extraData: {
        orderId,
        userId,
        planId: resolved.planId,
        billingPeriod: resolved.billingPeriod,
      },
    })
    const checkoutUrl = safeCheckoutUrl(checkout.link)
    await db
      .update(payments)
      .set({
        status: 'pending',
        providerPaymentId: checkout.id,
        providerTransactionId: checkout.transactionId,
        checkoutUrl,
      })
      .where(and(eq(payments.id, row.id), eq(payments.status, 'creating')))
    return {
      provider: 'mayar',
      orderId,
      checkoutUrl,
      amountIdr: resolved.amountIdr,
      creditsGranted: resolved.creditsGranted,
    }
  } catch (error) {
    logServerFailure('payment.mayar_checkout_failed')
    await db
      .update(payments)
      .set({ status: 'failed' })
      .where(and(eq(payments.id, row.id), eq(payments.status, 'creating')))
    throw error
  }
}

export async function createPaymentCore(params: {
  request: Request
  data: { planId: string; billingPeriod: string }
}): Promise<PaymentCheckoutResult> {
  const session = await getAuthSession(params.request)
  checkUserNotBanned(session.user)
  if (env.PAYMENTS_ENABLED !== 'true') checkoutUnavailable()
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
  if (isMayarCheckoutEnabled()) {
    return createMayarPaymentCheckout({
      userId: session.user.id,
      customer: { name: session.user.name, email: session.user.email },
      resolved,
    })
  }
  return createMidtransCheckout({ userId: session.user.id, resolved })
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
      providerTransactionId: status.transaction_id,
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
  if (isTerminalPaymentStatus(row.status)) return
  await applyMidtransStatus(row, signal)
}

async function applyProviderStatus(
  row: PaymentRow,
  signal?: AbortSignal,
): Promise<{
  row: PaymentRow
  settlement: { creditsGranted: number; balanceAfter: number } | null
}> {
  return row.provider === 'mayar'
    ? verifyMayarPayment(row, { signal })
    : applyMidtransStatus(row, signal)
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
  if (isTerminalPaymentStatus(row.status)) {
    return { status: row.status }
  }
  if (
    row.provider === 'mayar' ? !isMayarConfigured() : !env.MIDTRANS_SERVER_KEY
  )
    return { status: row.status }
  try {
    const applied = await applyProviderStatus(row)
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
      if (
        row.provider === 'mayar'
          ? !isMayarConfigured()
          : !env.MIDTRANS_SERVER_KEY
      )
        continue
      const before = row.status
      const applied = await applyProviderStatus(row)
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
      billingPeriod: payments.billingPeriod,
      provider: payments.provider,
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

export interface PaymentResultSummary {
  orderId: string
  planId: string
  billingPeriod: string
  provider: string
  status: string
  amountIdr: number
  creditsGranted: number
  createdAt: Date | null
  settledAt: Date | null
  fulfilledAt: Date | null
  balance: number
  activePlanId: PlanId
}

/**
 * Owner-scoped payment result for the return page. The state is read from the
 * database and, when still open, re-verified with the provider; browser
 * redirect parameters are never trusted as proof of payment.
 */
export async function getPaymentResultCore(params: {
  request: Request
  data: { orderId: string }
}): Promise<PaymentResultSummary> {
  const session = await getAuthSession(params.request)
  enforceRateLimit({
    key: `payment:result:${session.user.id}`,
    limit: RATE_LIMIT_PAYMENT_STATUS_PER_MINUTE,
    windowMs: RATE_LIMIT_WINDOW_MS,
  })
  const input = paymentStatusInput.parse(params.data)
  const row = await loadRow(input.orderId)
  if (!row || row.userId !== session.user.id) {
    throw new AppError('Payment not found', 404)
  }

  let current = row
  if (!isTerminalPaymentStatus(row.status)) {
    const configured =
      row.provider === 'mayar'
        ? isMayarConfigured()
        : Boolean(env.MIDTRANS_SERVER_KEY)
    if (configured) {
      try {
        current = (await applyProviderStatus(row)).row
      } catch (error) {
        logServerFailure('payment.result_failed')
        if (error instanceof ZonaApiError && error.code === 'ERR-021') {
          throw error
        }
      }
    }
  }

  const [account] = await db
    .select({ credits: users.credits, planId: users.planId })
    .from(users)
    .where(eq(users.id, session.user.id))
  const stored: string = account?.planId ?? ''
  return {
    orderId: current.orderId,
    planId: current.planId,
    billingPeriod: current.billingPeriod,
    provider: current.provider,
    status: current.status,
    amountIdr: current.amountIdr,
    creditsGranted: current.creditsGranted,
    createdAt: current.createdAt,
    settledAt: current.settledAt,
    fulfilledAt: current.fulfilledAt,
    balance: account?.credits ?? 0,
    activePlanId: isPlanId(stored) ? stored : 'free',
  }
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
