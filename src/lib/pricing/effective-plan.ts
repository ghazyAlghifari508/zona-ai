import {
  type PlanId,
  DEFAULT_PLAN_ID,
  getPlanById,
  highestPlan,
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

export interface EffectivePlan {
  planId: PlanId
  /** True when the automatic trial is the reason for premium access. */
  trialActive: boolean
  /** Set only while the trial is running. */
  trialExpiresAt: Date | null
  /** Set when an administrative grant supplies access. */
  adminGranted: boolean
  /** True when the account had a trial that has already ended. */
  trialExpired: boolean
}

/** Trial end instant derived from the authoritative activation time. */
export function trialExpiresAtFrom(startedAt: Date): Date {
  return new Date(startedAt.getTime() + TRIAL_DURATION_HOURS * 60 * 60 * 1000)
}

export function isTrialActive(trial: TrialEntitlement, now: Date): boolean {
  return now.getTime() < trial.expiresAt.getTime()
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

  let planId: PlanId = getPlanById(input.storedPlanId).id
  if (adminActive) {
    planId = highestPlan(planId, input.adminGrant?.planId ?? DEFAULT_PLAN_ID)
  }
  if (trialActive && input.trial !== null) {
    planId = highestPlan(planId, input.trial.planId)
  }

  return {
    planId,
    trialActive,
    trialExpiresAt: trialActive && input.trial ? input.trial.expiresAt : null,
    adminGranted: adminActive,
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
