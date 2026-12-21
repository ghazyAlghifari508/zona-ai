/**
 * @vitest-environment node
 */
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  userId: 'mayar-user-a',
  createMayarCheckout: vi.fn(),
  getMayarTransaction: vi.fn(),
  getMayarPaymentRequest: vi.fn(),
}))

vi.mock('../../src/lib/mayar/client', () => ({
  createMayarCheckout: mocks.createMayarCheckout,
  getMayarTransaction: mocks.getMayarTransaction,
  getMayarPaymentRequest: mocks.getMayarPaymentRequest,
}))

vi.mock('../../src/lib/auth/session', () => ({
  getAuthSession: vi.fn(async () => ({
    user: {
      id: mocks.userId,
      email: 'mayar-a@test.com',
      name: 'Mayar A',
    },
  })),
}))

import { db } from '../../src/lib/db/index'
import { creditTransactions, payments, users } from '../../src/lib/db/schema'
import { env } from '../../src/lib/env.server'
import { resetRateLimitForTest } from '../../src/lib/security/rate-limit'
import { ZonaApiError } from '../../src/lib/utils/errors'
import { mayarWebhook } from '../../src/routes/api/payments/mayar/webhook'
import {
  handleMayarWebhook,
  verifyMayarPayment,
} from '../../src/server/core/payment-mayar'
import {
  createPaymentCore,
  getPaymentResultCore,
} from '../../src/server/core/payments'

const USER_A = 'mayar-user-a'
const ORDER_1 = 'zona-pro-mayar-1'
const TX_1 = 'mayar-tx-1'
const PR_1 = 'mayar-pr-1'

async function insertUser() {
  await db.delete(users).where(eq(users.id, USER_A))
  await db.insert(users).values({
    id: USER_A,
    email: 'mayar-a@test.com',
    name: 'Mayar A',
    credits: 100,
  })
}

async function clean() {
  await db.delete(payments).where(eq(payments.userId, USER_A))
  await db.delete(users).where(eq(users.id, USER_A))
}

async function insertMayarRow(
  orderId: string,
  options: {
    status?: string
    transactionId?: string | null
    paymentRequestId?: string | null
    amountIdr?: number
    checkoutUrl?: string | null
    expiresAt?: Date | null
  } = {},
) {
  await db.insert(payments).values({
    userId: USER_A,
    planId: 'pro',
    billingPeriod: 'monthly',
    amountIdr: options.amountIdr ?? 49000,
    creditsGranted: 2000,
    status: options.status ?? 'pending',
    orderId,
    provider: 'mayar',
    providerPaymentId:
      options.paymentRequestId === null
        ? null
        : (options.paymentRequestId ?? PR_1),
    providerTransactionId:
      options.transactionId === null ? null : (options.transactionId ?? TX_1),
    checkoutUrl: options.checkoutUrl ?? null,
    expiresAt: options.expiresAt ?? null,
  })
}

async function loadRow(orderId: string) {
  const [row] = await db
    .select()
    .from(payments)
    .where(eq(payments.orderId, orderId))
  return row
}

async function requireRow(orderId: string) {
  const row = await loadRow(orderId)
  if (!row) throw new Error(`Missing payment row ${orderId}`)
  return row
}

async function balance(): Promise<number> {
  const [row] = await db
    .select({ credits: users.credits, planId: users.planId })
    .from(users)
    .where(eq(users.id, USER_A))
  return row?.credits ?? 0
}

async function plan(): Promise<string> {
  const [row] = await db
    .select({ planId: users.planId })
    .from(users)
    .where(eq(users.id, USER_A))
  return row?.planId ?? 'free'
}

async function purchaseEntries(): Promise<number> {
  const rows = await db
    .select()
    .from(creditTransactions)
    .where(eq(creditTransactions.userId, USER_A))
  return rows.filter((row) => row.type === 'purchase').length
}

function transaction(overrides: Record<string, unknown> = {}) {
  return {
    id: TX_1,
    amount: 49000,
    status: 'paid',
    paymentMethod: 'QRIS',
    extraData: { orderId: ORDER_1 },
    updatedAt: 1768375112056,
    ...overrides,
  }
}

function paymentRequest(overrides: Record<string, unknown> = {}) {
  return { id: PR_1, status: 'paid', amount: 49000, ...overrides }
}

function webhookPayload(
  data: Record<string, unknown> = {},
  event = 'payment.received',
) {
  return {
    event,
    data: {
      id: TX_1,
      transactionId: TX_1,
      status: 'SUCCESS',
      transactionStatus: 'paid',
      amount: 49000,
      ...data,
    },
  }
}

const SIGNAL = new AbortController().signal
const REQUEST = new Request('http://localhost:3000/pricing')

async function withMayarKey<T>(run: () => Promise<T>): Promise<T> {
  const previous = env.MAYAR_API_KEY
  env.MAYAR_API_KEY = 'mayar-test-key'
  try {
    return await run()
  } finally {
    env.MAYAR_API_KEY = previous
  }
}

beforeEach(async () => {
  mocks.userId = USER_A
  mocks.createMayarCheckout.mockReset()
  mocks.getMayarTransaction.mockReset()
  mocks.getMayarPaymentRequest.mockReset()
  await clean()
  await insertUser()
})

afterEach(async () => {
  await clean()
})

describe('verifyMayarPayment', () => {
  it('settles credits and entitlement when the API confirms a paid transaction', async () => {
    await insertMayarRow(ORDER_1)
    mocks.getMayarTransaction.mockResolvedValue(transaction())
    const row = await requireRow(ORDER_1)

    const result = await verifyMayarPayment(row)

    expect(result.settlement).toEqual({
      creditsGranted: 2000,
      balanceAfter: 2100,
    })
    expect(await balance()).toBe(2100)
    expect(await plan()).toBe('pro')
    const settled = await loadRow(ORDER_1)
    expect(settled?.status).toBe('paid')
    expect(settled?.fulfilledAt).not.toBeNull()
    expect(settled?.settledAt?.toISOString()).toBe(
      new Date(1768375112056).toISOString(),
    )
  })

  it('grants benefits exactly once across repeated verification', async () => {
    await insertMayarRow(ORDER_1)
    mocks.getMayarTransaction.mockResolvedValue(transaction())
    const row = await requireRow(ORDER_1)

    await verifyMayarPayment(row)
    const second = await verifyMayarPayment(await requireRow(ORDER_1))

    expect(second.settlement).toBeNull()
    expect(await balance()).toBe(2100)
    expect(await purchaseEntries()).toBe(1)
  })

  it('rejects a paid transaction whose amount disagrees', async () => {
    await insertMayarRow(ORDER_1)
    mocks.getMayarTransaction.mockResolvedValue(transaction({ amount: 1000 }))
    const row = await requireRow(ORDER_1)

    const failure = await verifyMayarPayment(row).then(
      () => null,
      (error: unknown) => error,
    )

    expect(failure).toBeInstanceOf(ZonaApiError)
    expect(failure).toMatchObject({ code: 'ERR-021' })
    expect(await balance()).toBe(100)
    expect((await loadRow(ORDER_1))?.status).toBe('pending')
  })

  it('rejects a transaction carrying another order identity', async () => {
    await insertMayarRow(ORDER_1)
    mocks.getMayarTransaction.mockResolvedValue(
      transaction({ extraData: { orderId: 'zona-pro-attacker' } }),
    )
    const row = await requireRow(ORDER_1)

    await expect(verifyMayarPayment(row)).rejects.toMatchObject({
      code: 'ERR-021',
    })
    expect(await balance()).toBe(100)
  })

  it('keeps the row pending while the transaction is unpaid', async () => {
    await insertMayarRow(ORDER_1)
    mocks.getMayarTransaction.mockResolvedValue(
      transaction({ status: 'created' }),
    )
    mocks.getMayarPaymentRequest.mockResolvedValue(
      paymentRequest({ status: 'unpaid' }),
    )
    const row = await requireRow(ORDER_1)

    const result = await verifyMayarPayment(row)

    expect(result.settlement).toBeNull()
    expect((await loadRow(ORDER_1))?.status).toBe('pending')
    expect(await balance()).toBe(100)
  })

  it('marks an expired transaction without granting benefits', async () => {
    await insertMayarRow(ORDER_1)
    mocks.getMayarTransaction.mockResolvedValue(
      transaction({ status: 'expired' }),
    )
    mocks.getMayarPaymentRequest.mockResolvedValue(
      paymentRequest({ status: 'unpaid' }),
    )
    const row = await requireRow(ORDER_1)

    await verifyMayarPayment(row)

    expect((await loadRow(ORDER_1))?.status).toBe('expired')
    expect(await balance()).toBe(100)
  })

  it('marks a closed payment request as cancelled', async () => {
    await insertMayarRow(ORDER_1, { transactionId: null })
    mocks.getMayarTransaction.mockResolvedValue(
      transaction({ status: 'created' }),
    )
    mocks.getMayarPaymentRequest.mockResolvedValue(
      paymentRequest({ status: 'closed' }),
    )
    const row = await requireRow(ORDER_1)

    await verifyMayarPayment(row)

    expect((await loadRow(ORDER_1))?.status).toBe('cancelled')
    expect(await balance()).toBe(100)
  })

  it('never re-opens a terminal row', async () => {
    await insertMayarRow(ORDER_1, { status: 'expired' })
    const row = await requireRow(ORDER_1)

    const result = await verifyMayarPayment(row)

    expect(result.settlement).toBeNull()
    expect(mocks.getMayarTransaction).not.toHaveBeenCalled()
    expect((await loadRow(ORDER_1))?.status).toBe('expired')
  })
})

describe('handleMayarWebhook', () => {
  it('ignores unrelated events without calling the provider', async () => {
    const result = await handleMayarWebhook(
      webhookPayload({}, 'payment.reminder'),
      SIGNAL,
    )

    expect(result).toBe('ignored')
    expect(mocks.getMayarTransaction).not.toHaveBeenCalled()
  })

  it('ignores a transaction that is not ours', async () => {
    const result = await handleMayarWebhook(
      webhookPayload({ transactionId: 'unknown-tx' }),
      SIGNAL,
    )

    expect(result).toBe('ignored')
    expect(mocks.getMayarTransaction).not.toHaveBeenCalled()
  })

  it('rejects a malformed payload', async () => {
    expect(await handleMayarWebhook({ data: {} }, SIGNAL)).toBe('invalid')
    expect(await handleMayarWebhook(null, SIGNAL)).toBe('invalid')
  })

  it('settles a known transaction once across duplicate deliveries', async () => {
    await insertMayarRow(ORDER_1)
    mocks.getMayarTransaction.mockResolvedValue(transaction())

    expect(await handleMayarWebhook(webhookPayload(), SIGNAL)).toBe('settled')
    expect(await handleMayarWebhook(webhookPayload(), SIGNAL)).toBe('ignored')

    expect(await balance()).toBe(2100)
    expect(await purchaseEntries()).toBe(1)
  })

  it('reports invalid when provider data contradicts the row', async () => {
    await insertMayarRow(ORDER_1)
    mocks.getMayarTransaction.mockResolvedValue(transaction({ amount: 1 }))

    expect(await handleMayarWebhook(webhookPayload(), SIGNAL)).toBe('invalid')
    expect(await balance()).toBe(100)
  })

  it('reports unavailable when the provider cannot be reached', async () => {
    await insertMayarRow(ORDER_1)
    mocks.getMayarTransaction.mockRejectedValue(
      new ZonaApiError(
        'ERR-020: Payment service is temporarily unavailable. (down)',
        'ERR-020',
        502,
        true,
      ),
    )

    expect(await handleMayarWebhook(webhookPayload(), SIGNAL)).toBe(
      'unavailable',
    )
    expect((await loadRow(ORDER_1))?.status).toBe('pending')
  })

  it('does not call the provider for an already terminal row', async () => {
    await insertMayarRow(ORDER_1, { status: 'paid' })

    expect(await handleMayarWebhook(webhookPayload(), SIGNAL)).toBe('ignored')
    expect(mocks.getMayarTransaction).not.toHaveBeenCalled()
  })
})

describe('Mayar checkout creation', () => {
  const previous = {
    payments: env.PAYMENTS_ENABLED,
    mayar: env.MAYAR_ENABLED,
    key: env.MAYAR_API_KEY,
  }

  beforeEach(() => {
    resetRateLimitForTest()
    env.PAYMENTS_ENABLED = 'true'
    env.MAYAR_ENABLED = 'true'
    env.MAYAR_API_KEY = 'mayar-test-key'
  })

  afterEach(() => {
    env.PAYMENTS_ENABLED = previous.payments
    env.MAYAR_ENABLED = previous.mayar
    env.MAYAR_API_KEY = previous.key
  })

  it('persists a pending transaction from server-side package values', async () => {
    mocks.createMayarCheckout.mockResolvedValue({
      id: PR_1,
      transactionId: TX_1,
      link: 'https://store.myr.id/pl/abc',
    })

    const result = await createPaymentCore({
      request: REQUEST,
      data: { planId: 'pro', billingPeriod: 'monthly' },
    })

    expect(result).toMatchObject({
      provider: 'mayar',
      amountIdr: 49000,
      creditsGranted: 2000,
      checkoutUrl: 'https://store.myr.id/pl/abc',
    })
    expect(mocks.createMayarCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        amountIdr: 49000,
        customerEmail: 'mayar-a@test.com',
        extraData: expect.objectContaining({
          planId: 'pro',
          billingPeriod: 'monthly',
        }),
      }),
    )
    const row = await requireRow(result.orderId)
    expect(row).toMatchObject({
      status: 'pending',
      provider: 'mayar',
      providerPaymentId: PR_1,
      providerTransactionId: TX_1,
      checkoutUrl: 'https://store.myr.id/pl/abc',
      amountIdr: 49000,
      creditsGranted: 2000,
    })
  })

  it('reuses an unexpired checkout instead of creating a duplicate', async () => {
    const expiresAt = new Date(Date.now() + 10 * 60_000)
    await insertMayarRow(ORDER_1, {
      checkoutUrl: 'https://store.myr.id/pl/reused',
      expiresAt,
    })

    const result = await createPaymentCore({
      request: REQUEST,
      data: { planId: 'pro', billingPeriod: 'monthly' },
    })

    expect(mocks.createMayarCheckout).not.toHaveBeenCalled()
    expect(result.orderId).toBe(ORDER_1)
    expect(result).toMatchObject({
      checkoutUrl: 'https://store.myr.id/pl/reused',
    })
  })

  it('marks the transaction failed when Mayar rejects checkout creation', async () => {
    mocks.createMayarCheckout.mockRejectedValue(
      new ZonaApiError(
        'ERR-020: Payment service is temporarily unavailable. (down)',
        'ERR-020',
        502,
        true,
      ),
    )

    await expect(
      createPaymentCore({
        request: REQUEST,
        data: { planId: 'ultra', billingPeriod: 'yearly' },
      }),
    ).rejects.toMatchObject({ code: 'ERR-020' })

    const rows = await db
      .select()
      .from(payments)
      .where(eq(payments.userId, USER_A))
    expect(rows).toHaveLength(1)
    expect(rows[0]?.status).toBe('failed')
    expect(rows[0]?.provider).toBe('mayar')
    expect(rows[0]?.amountIdr).toBe(1430000)
    expect(rows[0]?.creditsGranted).toBe(120000)
  })

  it('rejects an ineligible package before contacting the provider', async () => {
    await expect(
      createPaymentCore({
        request: REQUEST,
        data: { planId: 'free', billingPeriod: 'monthly' },
      }),
    ).rejects.toMatchObject({ status: 400 })
    expect(mocks.createMayarCheckout).not.toHaveBeenCalled()
  })
})

describe('Mayar webhook endpoint', () => {
  function post(body: string) {
    return mayarWebhook(
      new Request('http://localhost/api/payments/mayar/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      }),
    )
  }

  it('answers 200 for an ignored event', async () => {
    const response = await post(
      JSON.stringify(webhookPayload({}, 'payment.reminder')),
    )
    expect(response.status).toBe(200)
  })

  it('answers 400 for a malformed payload', async () => {
    expect((await post('{')).status).toBe(400)
    expect((await post(JSON.stringify({ data: {} }))).status).toBe(400)
  })

  it('answers 200 after settling a known transaction', async () => {
    await insertMayarRow(ORDER_1)
    mocks.getMayarTransaction.mockResolvedValue(transaction())
    const response = await post(JSON.stringify(webhookPayload()))
    expect(response.status).toBe(200)
    expect(await balance()).toBe(2100)
  })

  it('answers 400 when provider data contradicts the row', async () => {
    await insertMayarRow(ORDER_1)
    mocks.getMayarTransaction.mockResolvedValue(transaction({ amount: 1 }))
    const response = await post(JSON.stringify(webhookPayload()))
    expect(response.status).toBe(400)
    expect(await balance()).toBe(100)
  })

  it('answers 503 so Mayar retries when the provider is unavailable', async () => {
    await insertMayarRow(ORDER_1)
    mocks.getMayarTransaction.mockRejectedValue(
      new ZonaApiError(
        'ERR-020: Payment service is temporarily unavailable. (down)',
        'ERR-020',
        502,
        true,
      ),
    )
    const response = await post(JSON.stringify(webhookPayload()))
    expect(response.status).toBe(503)
  })
})

describe('getPaymentResultCore', () => {
  it('returns the owner payment with the live balance and package', async () => {
    await insertMayarRow(ORDER_1, { status: 'paid' })
    const result = await getPaymentResultCore({
      request: REQUEST,
      data: { orderId: ORDER_1 },
    })
    expect(result).toMatchObject({
      orderId: ORDER_1,
      status: 'paid',
      planId: 'pro',
      amountIdr: 49000,
      creditsGranted: 2000,
      balance: 100,
      activePlanId: 'free',
    })
  })

  it('settles a pending Mayar payment through the authenticated API', async () => {
    await insertMayarRow(ORDER_1)
    mocks.getMayarTransaction.mockResolvedValue(transaction())
    const result = await withMayarKey(() =>
      getPaymentResultCore({
        request: REQUEST,
        data: { orderId: ORDER_1 },
      }),
    )
    expect(result).toMatchObject({
      status: 'paid',
      balance: 2100,
      activePlanId: 'pro',
    })
  })

  it('keeps the pending state when the provider is unavailable', async () => {
    await insertMayarRow(ORDER_1)
    mocks.getMayarTransaction.mockRejectedValue(
      new ZonaApiError(
        'ERR-020: Payment service is temporarily unavailable. (down)',
        'ERR-020',
        502,
        true,
      ),
    )
    const result = await withMayarKey(() =>
      getPaymentResultCore({
        request: REQUEST,
        data: { orderId: ORDER_1 },
      }),
    )
    expect(result.status).toBe('pending')
    expect(mocks.getMayarTransaction).toHaveBeenCalled()
  })

  it('never exposes another account payment', async () => {
    await insertMayarRow(ORDER_1, { status: 'paid' })
    mocks.userId = 'mayar-user-b'
    try {
      const failure = await getPaymentResultCore({
        request: REQUEST,
        data: { orderId: ORDER_1 },
      }).then(
        () => null,
        (error: unknown) => error,
      )
      expect(failure).toMatchObject({ status: 404 })
    } finally {
      mocks.userId = USER_A
    }
  })
})

describe('Mayar webhook payload tolerance', () => {
  function post(body: string) {
    return mayarWebhook(
      new Request('http://localhost/api/payments/mayar/webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      }),
    )
  }

  it('accepts the documented payload where data.status is a boolean', async () => {
    await insertMayarRow(ORDER_1)
    mocks.getMayarTransaction.mockResolvedValue(transaction())
    const response = await post(
      JSON.stringify({
        event: 'payment.received',
        data: {
          id: TX_1,
          status: true,
          transactionStatus: 'paid',
          amount: 49000,
        },
      }),
    )
    expect(response.status).toBe(200)
    expect(await balance()).toBe(2100)
  })

  it('resolves a stored payment request id from the payload id', async () => {
    await insertMayarRow(ORDER_1)
    mocks.getMayarTransaction.mockResolvedValue(transaction())
    const response = await post(
      JSON.stringify({
        event: 'payment.received',
        data: { id: PR_1, status: 'SUCCESS' },
      }),
    )
    expect(response.status).toBe(200)
    expect(await balance()).toBe(2100)
  })

  it('ignores a membership event with an unrelated payload shape', async () => {
    const response = await post(
      JSON.stringify({
        event: 'membership.memberExpired',
        data: { memberId: 'MBR8X2QK', customerEmail: 'x@example.test' },
      }),
    )
    expect(response.status).toBe(200)
    expect(mocks.getMayarTransaction).not.toHaveBeenCalled()
  })
})

describe('Mayar verification call budget', () => {
  it('reads only the transaction when a transaction id exists', async () => {
    await insertMayarRow(ORDER_1)
    mocks.getMayarTransaction.mockResolvedValue(
      transaction({ status: 'created' }),
    )
    const row = await requireRow(ORDER_1)

    await verifyMayarPayment(row)

    expect(mocks.getMayarTransaction).toHaveBeenCalledTimes(1)
    expect(mocks.getMayarPaymentRequest).not.toHaveBeenCalled()
  })

  it('settles from the payment request when no transaction id is stored', async () => {
    await insertMayarRow(ORDER_1, { transactionId: null })
    mocks.getMayarPaymentRequest.mockResolvedValue(
      paymentRequest({ status: 'paid' }),
    )
    const row = await requireRow(ORDER_1)

    const result = await verifyMayarPayment(row)

    expect(result.settlement).toEqual({
      creditsGranted: 2000,
      balanceAfter: 2100,
    })
    expect(await balance()).toBe(2100)
    expect(await plan()).toBe('pro')
  })
})

describe('Mayar checkout link safety', () => {
  it('rejects a non-HTTPS checkout link and fails the transaction', async () => {
    const previous = {
      payments: env.PAYMENTS_ENABLED,
      mayar: env.MAYAR_ENABLED,
      key: env.MAYAR_API_KEY,
    }
    env.PAYMENTS_ENABLED = 'true'
    env.MAYAR_ENABLED = 'true'
    env.MAYAR_API_KEY = 'mayar-test-key'
    try {
      mocks.createMayarCheckout.mockResolvedValue({
        id: PR_1,
        transactionId: TX_1,
        link: 'http://store.myr.id/pl/abc',
      })
      await expect(
        createPaymentCore({
          request: REQUEST,
          data: { planId: 'pro', billingPeriod: 'monthly' },
        }),
      ).rejects.toMatchObject({ status: 503 })
      const rows = await db
        .select()
        .from(payments)
        .where(eq(payments.userId, USER_A))
      expect(rows).toHaveLength(1)
      expect(rows[0]?.status).toBe('failed')
      expect(rows[0]?.checkoutUrl).toBeNull()
    } finally {
      env.PAYMENTS_ENABLED = previous.payments
      env.MAYAR_ENABLED = previous.mayar
      env.MAYAR_API_KEY = previous.key
    }
  })
})
