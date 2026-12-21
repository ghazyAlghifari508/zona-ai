/**
 * Server-only administrator payment visibility.
 * NEVER import from client code.
 */
import { count, desc, eq, ilike, or } from 'drizzle-orm'
import { requireAdminSession } from '../../lib/auth/admin-guard'
import { db } from '../../lib/db/index'
import { payments, users } from '../../lib/db/schema'

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/admin-payments.ts is server-only')
}

export interface AdminPaymentItem {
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
  userEmail: string
}

export interface AdminPaymentsPage {
  payments: AdminPaymentItem[]
  total: number
  page: number
  limit: number
}

/**
 * Paginated payment list for administrators. Only display-level fields are
 * selected: no provider payloads, tokens or credentials.
 */
export async function listAdminPaymentsCore(params: {
  request: Request
  search?: string | null
  page?: number | null
  limit?: number | null
}): Promise<AdminPaymentsPage> {
  await requireAdminSession(params.request)

  const page = Math.max(1, params.page ?? 1)
  const limit = Math.min(100, Math.max(1, params.limit ?? 20))
  const offset = (page - 1) * limit
  const term = params.search?.trim()
  const where = term
    ? or(ilike(users.email, `%${term}%`), ilike(payments.orderId, `%${term}%`))
    : undefined

  const [totalRow] = await db
    .select({ total: count() })
    .from(payments)
    .innerJoin(users, eq(payments.userId, users.id))
    .where(where)

  const rows = await db
    .select({
      orderId: payments.orderId,
      planId: payments.planId,
      billingPeriod: payments.billingPeriod,
      provider: payments.provider,
      status: payments.status,
      amountIdr: payments.amountIdr,
      creditsGranted: payments.creditsGranted,
      createdAt: payments.createdAt,
      settledAt: payments.settledAt,
      fulfilledAt: payments.fulfilledAt,
      userEmail: users.email,
    })
    .from(payments)
    .innerJoin(users, eq(payments.userId, users.id))
    .where(where)
    .orderBy(desc(payments.createdAt))
    .limit(limit)
    .offset(offset)

  return {
    payments: rows,
    total: Number(totalRow?.total ?? 0),
    page,
    limit,
  }
}
