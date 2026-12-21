/**
 * @vitest-environment node
 */
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '../../src/lib/db/index'
import { creditTransactions, payments, users } from '../../src/lib/db/schema'
import { settlePaymentIfPending } from '../../src/server/core/payments'

const USER_ID = 'settle-user-a'

async function getBalance(userId: string): Promise<number> {
  const rows = await db
    .select({ credits: users.credits })
    .from(users)
    .where(eq(users.id, userId))
  return rows[0]?.credits ?? 0
}

async function getPlan(userId: string): Promise<string> {
  const rows = await db
    .select({ planId: users.planId })
    .from(users)
    .where(eq(users.id, userId))
  return rows[0]?.planId ?? 'free'
}

describe('settlePaymentIfPending', () => {
  beforeEach(async () => {
    await db.delete(users).where(eq(users.id, USER_ID))
    await db.insert(users).values({
      id: USER_ID,
      email: 'settle-a@test.com',
      name: 'A',
      credits: 100,
    })
  })

  afterEach(async () => {
    await db.delete(users).where(eq(users.id, USER_ID))
  })

  async function insertPendingPayment(
    orderId: string,
    credits: number,
    status: string,
    planId: 'pro' | 'ultra' = 'pro',
  ) {
    await db.insert(payments).values({
      userId: USER_ID,
      planId,
      billingPeriod: 'monthly',
      amountIdr: planId === 'ultra' ? 149000 : 49000,
      creditsGranted: credits,
      status,
      orderId,
    })
  }

  it('grants credits exactly once and records a purchase transaction', async () => {
    await insertPendingPayment('zona-pro-settle-1', 2000, 'pending')
    const first = await settlePaymentIfPending({
      orderId: 'zona-pro-settle-1',
      midtransTransactionId: 'tx-1',
      paymentType: 'qris',
      settledAt: new Date(),
    })
    expect(first).toEqual({ creditsGranted: 2000, balanceAfter: 2100 })
    expect(await getBalance(USER_ID)).toBe(2100)
    expect(await getPlan(USER_ID)).toBe('pro')

    const second = await settlePaymentIfPending({
      orderId: 'zona-pro-settle-1',
      settledAt: new Date(),
    })
    expect(second).toBeNull()
    expect(await getBalance(USER_ID)).toBe(2100)
    expect(await getPlan(USER_ID)).toBe('pro')

    const txs = await db
      .select()
      .from(creditTransactions)
      .where(eq(creditTransactions.userId, USER_ID))
    expect(txs).toHaveLength(1)
    expect(txs[0]?.type).toBe('purchase')
    expect(txs[0]?.amount).toBe(2000)
    expect(txs[0]?.balanceAfter).toBe(2100)
  })

  it('grants Ultra and never downgrades an existing Ultra entitlement', async () => {
    await db.update(users).set({ planId: 'ultra' }).where(eq(users.id, USER_ID))
    await insertPendingPayment('zona-pro-settle-4', 2000, 'pending', 'pro')
    await settlePaymentIfPending({
      orderId: 'zona-pro-settle-4',
      settledAt: new Date(),
    })
    expect(await getPlan(USER_ID)).toBe('ultra')
    expect(await getBalance(USER_ID)).toBe(2100)

    await insertPendingPayment('zona-ultra-settle-5', 10000, 'pending', 'ultra')
    await settlePaymentIfPending({
      orderId: 'zona-ultra-settle-5',
      settledAt: new Date(),
    })
    expect(await getPlan(USER_ID)).toBe('ultra')
    expect(await getBalance(USER_ID)).toBe(12100)
  })

  it('never settles a terminal payment row', async () => {
    await insertPendingPayment('zona-pro-settle-2', 2000, 'failed')
    const result = await settlePaymentIfPending({
      orderId: 'zona-pro-settle-2',
      settledAt: new Date(),
    })
    expect(result).toBeNull()
    expect(await getBalance(USER_ID)).toBe(100)
    expect(await getPlan(USER_ID)).toBe('free')
  })

  it('settles rows stuck in creating', async () => {
    await insertPendingPayment('zona-pro-settle-3', 2000, 'creating')
    const result = await settlePaymentIfPending({
      orderId: 'zona-pro-settle-3',
      settledAt: new Date(),
    })
    expect(result).toEqual({ creditsGranted: 2000, balanceAfter: 2100 })
    expect(await getPlan(USER_ID)).toBe('pro')
  })

  it('records provider identity, event and fulfillment time on settlement', async () => {
    await insertPendingPayment('zona-pro-settle-6', 2000, 'pending')
    const before = new Date()
    await settlePaymentIfPending({
      orderId: 'zona-pro-settle-6',
      providerTransactionId: 'mayar-tx-1',
      providerEventId: 'evt-1',
      settledAt: new Date('2026-12-21T10:00:00Z'),
    })
    const [row] = await db
      .select()
      .from(payments)
      .where(eq(payments.orderId, 'zona-pro-settle-6'))
    expect(row?.providerTransactionId).toBe('mayar-tx-1')
    expect(row?.providerEventId).toBe('evt-1')
    expect(row?.settledAt?.toISOString()).toBe('2026-12-21T10:00:00.000Z')
    expect(row?.fulfilledAt?.getTime()).toBeGreaterThanOrEqual(before.getTime())
  })

  it('grants exactly once under concurrent settlement', async () => {
    await insertPendingPayment('zona-pro-settle-concurrent', 2000, 'pending')
    const results = await Promise.all([
      settlePaymentIfPending({
        orderId: 'zona-pro-settle-concurrent',
        settledAt: new Date(),
      }),
      settlePaymentIfPending({
        orderId: 'zona-pro-settle-concurrent',
        settledAt: new Date(),
      }),
      settlePaymentIfPending({
        orderId: 'zona-pro-settle-concurrent',
        settledAt: new Date(),
      }),
    ])
    expect(results.filter((result) => result !== null)).toHaveLength(1)
    expect(await getBalance(USER_ID)).toBe(2100)
    const txs = await db
      .select()
      .from(creditTransactions)
      .where(eq(creditTransactions.userId, USER_ID))
    expect(txs).toHaveLength(1)
  })
})
