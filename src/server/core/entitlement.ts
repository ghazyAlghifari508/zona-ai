import { and, eq, isNull, sql } from 'drizzle-orm'
import { db } from '../../lib/db/index'
import {
  adminEntitlementGrants,
  trialEntitlements,
  users,
} from '../../lib/db/schema'
import { authoritativeNow } from '../../lib/pricing/clock'
import {
  type EffectivePlanSource,
  resolveEffectivePlan,
} from '../../lib/pricing/effective-plan'
import { DEFAULT_PLAN_ID, isPlanId, type PlanId } from '../../lib/pricing/plans'

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/entitlement.ts is server-only')
}

export { authoritativeNow, setEntitlementClock } from '../../lib/pricing/clock'

export interface AccountEntitlement {
  /** Effective plan after resolving every valid entitlement source. */
  planId: PlanId
  /** Spendable credits: permanent balance plus non-expired trial credits. */
  credits: number
  /** Which source supplies the effective plan. */
  source: EffectivePlanSource
  trialActive: boolean
  trialStartedAt: Date | null
  trialExpiresAt: Date | null
  trialExpired: boolean
  /** Trial credits still spendable; zero once the trial has ended. */
  trialCredits: number
  adminGranted: boolean
  adminPlanId: PlanId | null
}

export interface AccountPlanCredits {
  planId: PlanId
  credits: number
}

interface AccountEntitlementRow {
  storedPlanId: string | null
  storedCredits: number | null
  storedTrialCredits: number | null
  trialPlanId: string | null
  trialStartedAt: Date | null
  trialExpiresAt: Date | null
  adminPlanId: string | null
}

function toPlanId(value: string | null | undefined): PlanId {
  return value !== null && value !== undefined && isPlanId(value)
    ? value
    : DEFAULT_PLAN_ID
}

/**
 * Canonical account entitlement read. Every authorization path (model
 * selection, inference, credits, pricing, admin views) resolves the plan here,
 * so a client can never supply a plan, an expiry, or a balance.
 */
export async function resolveAccountEntitlement(
  userId: string,
  options: { now?: Date } = {},
): Promise<AccountEntitlement> {
  const [row] = await db
    .select({
      storedPlanId: users.planId,
      storedCredits: users.credits,
      storedTrialCredits: users.trialCredits,
      trialPlanId: trialEntitlements.planId,
      trialStartedAt: trialEntitlements.startedAt,
      trialExpiresAt: trialEntitlements.expiresAt,
      adminPlanId: adminEntitlementGrants.planId,
    })
    .from(users)
    .leftJoin(trialEntitlements, eq(trialEntitlements.userId, users.id))
    .leftJoin(
      adminEntitlementGrants,
      and(
        eq(adminEntitlementGrants.userId, users.id),
        isNull(adminEntitlementGrants.revokedAt),
      ),
    )
    .where(eq(users.id, userId))
    .limit(1)

  const now = options.now ?? authoritativeNow()
  const entitlementRow: AccountEntitlementRow = {
    storedPlanId: row?.storedPlanId ?? null,
    storedCredits: row?.storedCredits ?? null,
    storedTrialCredits: row?.storedTrialCredits ?? null,
    trialPlanId: row?.trialPlanId ?? null,
    trialStartedAt: row?.trialStartedAt ?? null,
    trialExpiresAt: row?.trialExpiresAt ?? null,
    adminPlanId: row?.adminPlanId ?? null,
  }

  const trial =
    entitlementRow.trialExpiresAt === null
      ? null
      : {
          planId: toPlanId(entitlementRow.trialPlanId),
          expiresAt: entitlementRow.trialExpiresAt,
        }
  const admin =
    entitlementRow.adminPlanId === null
      ? null
      : { planId: toPlanId(entitlementRow.adminPlanId) }

  const effective = resolveEffectivePlan({
    storedPlanId: toPlanId(entitlementRow.storedPlanId),
    trial,
    adminGrant: admin,
    now,
  })

  const storedCredits = entitlementRow.storedCredits ?? 0
  const storedTrialCredits = Math.max(0, entitlementRow.storedTrialCredits ?? 0)
  const spendableTrialCredits = effective.trialActive
    ? Math.min(storedTrialCredits, storedCredits)
    : 0
  const credits = storedCredits - (storedTrialCredits - spendableTrialCredits)

  return {
    planId: effective.planId,
    credits,
    source: effective.source,
    trialActive: effective.trialActive,
    trialStartedAt: entitlementRow.trialStartedAt,
    trialExpiresAt: effective.trialExpiresAt,
    trialExpired: effective.trialExpired,
    trialCredits: spendableTrialCredits,
    adminGranted: effective.adminGranted,
    adminPlanId: effective.adminPlanId,
  }
}

/** Plan and spendable credits only; the shape every existing caller expects. */
export async function getAccountPlanAndCredits(
  userId: string,
): Promise<AccountPlanCredits> {
  const entitlement = await resolveAccountEntitlement(userId)
  return { planId: entitlement.planId, credits: entitlement.credits }
}

/** True while an authoritative server clock is before the trial expiry. */
export async function isTrialWindowOpen(
  userId: string,
  now: Date,
): Promise<boolean> {
  const [row] = await db
    .select({ expiresAt: trialEntitlements.expiresAt })
    .from(trialEntitlements)
    .where(eq(trialEntitlements.userId, userId))
    .limit(1)
  return row !== undefined && now.getTime() < row.expiresAt.getTime()
}

/**
 * Locks trial credits out of the spendable balance once the window closes.
 * Idempotent and safe to call from any account-state read; the resolver
 * already treats expired trial credits as unusable, so this only keeps the
 * stored counter honest. No cron is required for correctness.
 */
export async function expireTrialCredits(
  userId: string,
  now: Date = authoritativeNow(),
): Promise<number> {
  const result = await db.execute(sql`
    UPDATE users u
    SET trial_credits = 0
    WHERE u.id = ${userId}
      AND u.trial_credits > 0
      AND NOT EXISTS (
        SELECT 1 FROM trial_entitlements te
        WHERE te.user_id = u.id AND te.expires_at > ${now}
      )
    RETURNING u.credits
  `)
  return readCreditRows(result)[0]?.credits ?? 0
}

function isCreditRow(value: unknown): value is { credits: number } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'credits' in value &&
    typeof value.credits === 'number'
  )
}

/** postgres-js returns rows directly; some drivers wrap them in `rows`. */
function readCreditRows(result: unknown): Array<{ credits: number }> {
  if (Array.isArray(result)) return result.filter(isCreditRow)
  if (
    typeof result === 'object' &&
    result !== null &&
    'rows' in result &&
    Array.isArray(result.rows)
  ) {
    return result.rows.filter(isCreditRow)
  }
  return []
}
