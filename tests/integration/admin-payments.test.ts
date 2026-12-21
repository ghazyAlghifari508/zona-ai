/**
 * @vitest-environment node
 */
import { eq, inArray } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { auth } from '../../src/lib/auth/auth'
import { db } from '../../src/lib/db/index'
import { payments, users } from '../../src/lib/db/schema'
import { AppError } from '../../src/lib/utils/errors'
import { listAdminPaymentsCore } from '../../src/server/core/admin-payments'

const OWNER_ID = 'admin-payments-owner'
const OTHER_ID = 'admin-payments-other'

function sessionFor(role: 'admin' | 'user') {
  const now = new Date()
  return {
    session: {
      id: `s-${role}`,
      createdAt: now,
      updatedAt: now,
      userId: `session-${role}`,
      expiresAt: new Date(Date.now() + 86_400_000),
      token: `tok-${role}`,
    },
    user: {
      id: `session-${role}`,
      email: `${role}@example.test`,
      name: role,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
      role,
      banned: false,
    },
  }
}

const REQUEST = new Request('http://localhost:3000/admin/payments')

async function seed() {
  await db
    .delete(payments)
    .where(inArray(payments.userId, [OWNER_ID, OTHER_ID]))
  await db.delete(users).where(inArray(users.id, [OWNER_ID, OTHER_ID]))
  await db.insert(users).values([
    {
      id: OWNER_ID,
      email: 'owner@payments.test',
      name: 'Owner',
      credits: 100,
    },
    {
      id: OTHER_ID,
      email: 'other@payments.test',
      name: 'Other',
      credits: 100,
    },
  ])
  await db.insert(payments).values([
    {
      userId: OWNER_ID,
      planId: 'pro',
      billingPeriod: 'monthly',
      amountIdr: 49000,
      creditsGranted: 2000,
      status: 'paid',
      orderId: 'zona-pro-admin-1',
      provider: 'mayar',
      providerPaymentId: 'pr-a',
      providerTransactionId: 'tx-a',
      checkoutUrl: 'https://store.myr.id/pl/a',
      fulfilledAt: new Date('2026-12-21T10:00:00Z'),
      createdAt: new Date('2026-12-21T09:00:00Z'),
    },
    {
      userId: OTHER_ID,
      planId: 'ultra',
      billingPeriod: 'yearly',
      amountIdr: 1430000,
      creditsGranted: 120000,
      status: 'pending',
      orderId: 'zona-ultra-admin-2',
      provider: 'midtrans',
      createdAt: new Date('2026-12-21T11:00:00Z'),
    },
  ])
}

async function cleanup() {
  await db
    .delete(payments)
    .where(inArray(payments.userId, [OWNER_ID, OTHER_ID]))
  await db.delete(users).where(inArray(users.id, [OWNER_ID, OTHER_ID]))
}

beforeEach(async () => {
  vi.restoreAllMocks()
  await seed()
})

afterEach(async () => {
  await cleanup()
})

describe('listAdminPaymentsCore', () => {
  it('rejects a non-admin account with 403', async () => {
    vi.spyOn(auth.api, 'getSession').mockResolvedValueOnce(
      sessionFor('user') as unknown as Awaited<
        ReturnType<typeof auth.api.getSession>
      >,
    )
    const failure = await listAdminPaymentsCore({ request: REQUEST }).then(
      () => null,
      (error: unknown) => error,
    )
    expect(failure).toBeInstanceOf(AppError)
    expect(failure).toMatchObject({ status: 403 })
  })

  it('lists every account payment newest first with only safe fields', async () => {
    vi.spyOn(auth.api, 'getSession').mockResolvedValueOnce(
      sessionFor('admin') as unknown as Awaited<
        ReturnType<typeof auth.api.getSession>
      >,
    )
    const result = await listAdminPaymentsCore({ request: REQUEST })

    expect(result.total).toBe(2)
    expect(result.payments.map((row) => row.orderId)).toEqual([
      'zona-ultra-admin-2',
      'zona-pro-admin-1',
    ])
    expect(result.payments[1]).toMatchObject({
      userEmail: 'owner@payments.test',
      planId: 'pro',
      provider: 'mayar',
      status: 'paid',
      amountIdr: 49000,
      creditsGranted: 2000,
    })
    expect(Object.keys(result.payments[0] ?? {}).sort()).toEqual([
      'amountIdr',
      'billingPeriod',
      'createdAt',
      'creditsGranted',
      'fulfilledAt',
      'orderId',
      'planId',
      'provider',
      'settledAt',
      'status',
      'userEmail',
    ])
  })

  it('filters by order id or customer email', async () => {
    vi.spyOn(auth.api, 'getSession').mockResolvedValueOnce(
      sessionFor('admin') as unknown as Awaited<
        ReturnType<typeof auth.api.getSession>
      >,
    )
    const byOrder = await listAdminPaymentsCore({
      request: REQUEST,
      search: 'zona-pro-admin-1',
    })
    expect(byOrder.payments.map((row) => row.orderId)).toEqual([
      'zona-pro-admin-1',
    ])

    vi.spyOn(auth.api, 'getSession').mockResolvedValueOnce(
      sessionFor('admin') as unknown as Awaited<
        ReturnType<typeof auth.api.getSession>
      >,
    )
    const byEmail = await listAdminPaymentsCore({
      request: REQUEST,
      search: 'other@payments.test',
    })
    expect(byEmail.payments.map((row) => row.orderId)).toEqual([
      'zona-ultra-admin-2',
    ])
  })

  it('paginates deterministically', async () => {
    vi.spyOn(auth.api, 'getSession').mockResolvedValueOnce(
      sessionFor('admin') as unknown as Awaited<
        ReturnType<typeof auth.api.getSession>
      >,
    )
    const page = await listAdminPaymentsCore({
      request: REQUEST,
      page: 2,
      limit: 1,
    })
    expect(page).toMatchObject({ page: 2, limit: 1, total: 2 })
    expect(page.payments.map((row) => row.orderId)).toEqual([
      'zona-pro-admin-1',
    ])
  })
})
