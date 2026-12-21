import { eq } from 'drizzle-orm'
import { db } from '../../lib/db/index'
import { users } from '../../lib/db/schema'
import { DEFAULT_PLAN_ID, isPlanId, type PlanId } from '../../lib/pricing/plans'

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/entitlement.ts is server-only')
}

export interface AccountPlanCredits {
  planId: PlanId
  credits: number
}

/**
 * Canonical account entitlement read. The stored package is the only
 * source of truth; clients can never supply it.
 */
export async function getAccountPlanAndCredits(
  userId: string,
): Promise<AccountPlanCredits> {
  const [row] = await db
    .select({ planId: users.planId, credits: users.credits })
    .from(users)
    .where(eq(users.id, userId))
  return {
    planId: row && isPlanId(row.planId) ? row.planId : DEFAULT_PLAN_ID,
    credits: row?.credits ?? 0,
  }
}
