import { describe, expect, it } from 'vitest'
import { ANALYTICS_CONSENT_KEY } from '../../src/lib/analytics/analytics'
import {
  ANALYTICS_CONSENT_DISMISS_KEY,
  clearAnalyticsConsentDismissal,
  dismissAnalyticsConsentForSession,
  readAnalyticsConsentDismissal,
  readStoredAnalyticsConsent,
  storeAnalyticsConsent,
} from '../../src/lib/analytics/consent'

function createStorage(initial: Record<string, string> = {}) {
  const entries = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => {
      entries.set(key, value)
    },
    snapshot: () => Object.fromEntries(entries),
  }
}

const unreadableStorage = {
  getItem: () => {
    throw new Error('blocked')
  },
  setItem: () => {
    throw new Error('blocked')
  },
}

describe('analytics consent storage', () => {
  it('reads only explicit decisions and falls back to unset', () => {
    expect(readStoredAnalyticsConsent(createStorage())).toBe('unset')
    expect(
      readStoredAnalyticsConsent(createStorage({ [ANALYTICS_CONSENT_KEY]: 'granted' })),
    ).toBe('granted')
    expect(
      readStoredAnalyticsConsent(createStorage({ [ANALYTICS_CONSENT_KEY]: 'denied' })),
    ).toBe('denied')
    expect(
      readStoredAnalyticsConsent(createStorage({ [ANALYTICS_CONSENT_KEY]: 'maybe' })),
    ).toBe('unset')
    expect(readStoredAnalyticsConsent(unreadableStorage)).toBe('unset')
    expect(readStoredAnalyticsConsent(null)).toBe('unset')
  })

  it('persists the explicit decision under the existing consent key', () => {
    const storage = createStorage()
    expect(storeAnalyticsConsent('granted', storage)).toBe(true)
    expect(storage.snapshot()).toEqual({ [ANALYTICS_CONSENT_KEY]: 'granted' })
    expect(storeAnalyticsConsent('denied', storage)).toBe(true)
    expect(readStoredAnalyticsConsent(storage)).toBe('denied')
  })

  it('fails closed when consent storage is unavailable', () => {
    expect(storeAnalyticsConsent('granted', unreadableStorage)).toBe(false)
    expect(storeAnalyticsConsent('granted', null)).toBe(false)
  })

  it('keeps dismissal in session storage without touching persisted consent', () => {
    const storage = createStorage()
    expect(readAnalyticsConsentDismissal(storage)).toBe(false)

    dismissAnalyticsConsentForSession(storage)
    expect(readAnalyticsConsentDismissal(storage)).toBe(true)
    expect(storage.snapshot()).toEqual({
      [ANALYTICS_CONSENT_DISMISS_KEY]: 'dismissed',
    })
    expect(readStoredAnalyticsConsent(storage)).toBe('unset')

    clearAnalyticsConsentDismissal(storage)
    expect(readAnalyticsConsentDismissal(storage)).toBe(false)
  })

  it('does not treat an unreadable session store as dismissal', () => {
    expect(readAnalyticsConsentDismissal(unreadableStorage)).toBe(false)
    expect(() =>
      dismissAnalyticsConsentForSession(unreadableStorage),
    ).not.toThrow()
    expect(() =>
      clearAnalyticsConsentDismissal(unreadableStorage),
    ).not.toThrow()
  })
})
