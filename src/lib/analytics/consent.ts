import {
  ANALYTICS_CONSENT_KEY,
  type AnalyticsConsentChoice,
  parseAnalyticsConsent,
} from './analytics'

export const ANALYTICS_CONSENT_DISMISS_KEY =
  'zona-ai:analytics-consent:dismissed:v1'

export type AnalyticsConsentDecision = Exclude<AnalyticsConsentChoice, 'unset'>

type ConsentStorage = Pick<Storage, 'getItem' | 'setItem'>

function getBrowserStorage(kind: 'local' | 'session'): ConsentStorage | null {
  if (typeof window === 'undefined') return null
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage
  } catch {
    return null
  }
}

export function readStoredAnalyticsConsent(
  storage: ConsentStorage | null = getBrowserStorage('local'),
): AnalyticsConsentChoice {
  if (!storage) return 'unset'
  try {
    return parseAnalyticsConsent(storage.getItem(ANALYTICS_CONSENT_KEY))
  } catch {
    return 'unset'
  }
}

export function storeAnalyticsConsent(
  decision: AnalyticsConsentDecision,
  storage: ConsentStorage | null = getBrowserStorage('local'),
): boolean {
  if (!storage) return false
  try {
    storage.setItem(ANALYTICS_CONSENT_KEY, decision)
    return true
  } catch {
    return false
  }
}

export function readAnalyticsConsentDismissal(
  storage: ConsentStorage | null = getBrowserStorage('session'),
): boolean {
  if (!storage) return false
  try {
    return storage.getItem(ANALYTICS_CONSENT_DISMISS_KEY) === 'dismissed'
  } catch {
    return false
  }
}

// Session-only presentation state; it never becomes persisted consent.
export function dismissAnalyticsConsentForSession(
  storage: ConsentStorage | null = getBrowserStorage('session'),
): void {
  if (!storage) return
  try {
    storage.setItem(ANALYTICS_CONSENT_DISMISS_KEY, 'dismissed')
  } catch {
    return
  }
}

export function clearAnalyticsConsentDismissal(
  storage: ConsentStorage | null = getBrowserStorage('session'),
): void {
  if (!storage) return
  try {
    storage.setItem(ANALYTICS_CONSENT_DISMISS_KEY, '')
  } catch {
    return
  }
}
