import {
  DEFAULT_PLAN_ID,
  getPlanById,
  highestPlan,
  type PlanId,
  TRIAL_DURATION_HOURS,
  TRIAL_PLAN_ID,
} from './plans'

/**
 * Entitlement sources, strongest last in `ENTITLEMENT_SOURCES`.
 * `free` is the absence of a grant; the stored package column is the paid
 * entitlement and never carries trial or admin grants.
 */
export const ENTITLEMENT_SOURCES = ['trial', 'admin'] as const

export type EntitlementSource = (typeof ENTITLEMENT_SOURCES)[number]

export interface TrialEntitlement {
  planId: PlanId
  expiresAt: Date
}

export interface AdminEntitlement {
  planId: PlanId
}

export interface EffectivePlanInput {
  /** Stored package entitlement: paid purchases only. */
  storedPlanId: PlanId
  /** Automatic trial row, or null when the account never had one. */
  trial: TrialEntitlement | null
  /** Active administrative grant, or null. */
  adminGrant: AdminEntitlement | null
  /** Authoritative server time. */
  now: Date
}

export type EffectivePlanSource = 'paid' | 'admin' | 'trial' | 'free'

export interface EffectivePlan {
  planId: PlanId
  /** Which valid source supplies the effective plan. */
  source: EffectivePlanSource
  /** True while the automatic trial is still inside its window. */
  trialActive: boolean
  /** Set only while the trial is running. */
  trialExpiresAt: Date | null
  /** Set when an administrative grant supplies access. */
  adminGranted: boolean
  /** Plan supplied by an administrative grant, or null. */
  adminPlanId: PlanId | null
  /** True when the account had a trial that has already ended. */
  trialExpired: boolean
}

/** Trial end instant derived from the authoritative activation time. */
export function trialExpiresAtFrom(startedAt: Date): Date {
  return new Date(startedAt.getTime() + TRIAL_DURATION_HOURS * 60 * 60 * 1000)
}

export function isTrialActive(
  trial: TrialEntitlement,
  now: Date | number,
): boolean {
  const nowMs = typeof now === 'number' ? now : now.getTime()
  return nowMs < trial.expiresAt.getTime()
}

/**
 * Single authoritative resolver shared by every authorization path.
 * Precedence: paid package, then administrative grant, then the trial.
 * A stronger source always wins, so an expired trial can never downgrade a
 * paid or administrative entitlement and Ultra is never reduced to Pro.
 */
export function resolveEffectivePlan(input: EffectivePlanInput): EffectivePlan {
  const nowMs = input.now.getTime()
  const adminActive = input.adminGrant !== null
  const trialActive = input.trial !== null && isTrialActive(input.trial, nowMs)

  const paidPlanId = getPlanById(input.storedPlanId).id
  let planId: PlanId = paidPlanId
  const adminPlanId = adminActive
    ? (input.adminGrant?.planId ?? DEFAULT_PLAN_ID)
    : null
  if (adminPlanId !== null) {
    planId = highestPlan(planId, adminPlanId)
  }
  if (trialActive && input.trial !== null) {
    planId = highestPlan(planId, input.trial.planId)
  }

  let source: EffectivePlanSource = 'free'
  if (paidPlanId !== 'free' && planId === paidPlanId) {
    source = 'paid'
  } else if (adminPlanId !== null && planId === adminPlanId) {
    source = 'admin'
  } else if (
    trialActive &&
    input.trial !== null &&
    planId === input.trial.planId
  ) {
    source = 'trial'
  }

  return {
    planId,
    source,
    trialActive,
    trialExpiresAt: trialActive && input.trial ? input.trial.expiresAt : null,
    adminGranted: adminActive,
    adminPlanId,
    trialExpired: input.trial !== null && !trialActive,
  }
}

/** Whole days left in the trial, rounded up so the last day still reads "1". */
export function trialDaysRemaining(expiresAt: Date, now: Date): number {
  const remainingMs = expiresAt.getTime() - now.getTime()
  if (remainingMs <= 0) return 0
  return Math.ceil(remainingMs / (24 * 60 * 60 * 1000))
}

/** Trial plan id, exposed so callers never hardcode the trial tier. */
export function trialPlanId(): PlanId {
  return TRIAL_PLAN_ID
}
