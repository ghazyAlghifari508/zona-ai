import { DISPLAY_LOCALE, DISPLAY_TIME_ZONE } from '../utils/constants'
import { getPlanById, type PlanId } from './plans'

/** Serializable entitlement state shared by server loaders and client UI. */
export interface EntitlementSummary {
  source: 'paid' | 'admin' | 'trial' | 'free'
  trialActive: boolean
  trialExpiresAt: string | Date | null
  trialExpired: boolean
  trialDaysRemaining: number
  trialCredits: number
  adminGranted: boolean
}

export interface EntitlementPresentation {
  planName: string
  /** Short badge label: "Pro trial", "Pro", "Ultra", "Free". */
  planLabel: string
  /** One concise status line, or null when nothing needs saying. */
  detail: string | null
  /** Expiry sentence for the account panel, or null. */
  expiryNote: string | null
}

/** Calendar date of the trial end in the app's locale, without a countdown. */
export function formatTrialExpiry(expiresAt: string | Date): string {
  const date = expiresAt instanceof Date ? expiresAt : new Date(expiresAt)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(DISPLAY_LOCALE, {
    day: 'numeric',
    month: 'long',
    timeZone: DISPLAY_TIME_ZONE,
  }).format(date)
}

/**
 * Turns the effective plan plus entitlement summary into restrained copy.
 * Permanent admin grants never show a countdown or a paid-subscription label.
 */
export function presentEntitlement(
  planId: PlanId,
  summary?: EntitlementSummary | null,
): EntitlementPresentation {
  const plan = getPlanById(planId)
  // A permanent admin grant or paid package never shows a trial countdown.
  const trialGoverns =
    summary?.trialActive === true &&
    summary.adminGranted !== true &&
    summary.source === 'trial'
  if (trialGoverns && summary && summary.trialDaysRemaining > 0) {
    const expiry = summary.trialExpiresAt
      ? formatTrialExpiry(summary.trialExpiresAt)
      : ''
    return {
      planName: plan.name,
      planLabel: 'Pro trial',
      detail: `${summary.trialDaysRemaining} hari tersisa`,
      expiryNote: expiry ? `Akses Pro berakhir pada ${expiry}.` : null,
    }
  }
  if (
    summary?.trialExpired &&
    summary.source === 'free' &&
    !summary.adminGranted
  ) {
    return {
      planName: plan.name,
      planLabel: plan.name,
      detail: 'Pro trial telah berakhir.',
      expiryNote: null,
    }
  }
  return {
    planName: plan.name,
    planLabel: plan.name,
    detail: null,
    expiryNote: null,
  }
}
