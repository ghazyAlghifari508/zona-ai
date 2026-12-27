import { describe, expect, it } from 'vitest'
import {
  type EntitlementSummary,
  formatTrialExpiry,
  presentEntitlement,
} from '../../src/lib/pricing/entitlement-summary'

const EXPIRES = '2027-01-03T17:00:00.000Z' // 2027-01-04 00:00 Asia/Jakarta

function summary(
  overrides: Partial<EntitlementSummary> = {},
): EntitlementSummary {
  return {
    source: 'trial',
    trialActive: true,
    trialExpiresAt: EXPIRES,
    trialExpired: false,
    trialDaysRemaining: 7,
    trialCredits: 300,
    adminGranted: false,
    ...overrides,
  }
}

describe('trial expiry date rendering', () => {
  it('renders the pinned display date for a fixed instant', () => {
    expect(formatTrialExpiry(EXPIRES)).toBe('4 Januari')
  })

  it('accepts a Date and a serialized ISO string identically', () => {
    expect(formatTrialExpiry(new Date(EXPIRES))).toBe(
      formatTrialExpiry(EXPIRES),
    )
  })

  it('renders identical text when the process timezone changes', () => {
    const original = process.env.TZ
    try {
      process.env.TZ = 'UTC'
      const utc = formatTrialExpiry(EXPIRES)
      process.env.TZ = 'America/Los_Angeles'
      const la = formatTrialExpiry(EXPIRES)
      process.env.TZ = 'Pacific/Kiritimati'
      const kiritimati = formatTrialExpiry(EXPIRES)
      expect(utc).toBe('4 Januari')
      expect(la).toBe(utc)
      expect(kiritimati).toBe(utc)
    } finally {
      if (original === undefined) delete process.env.TZ
      else process.env.TZ = original
    }
  })

  it('is stable across repeated calls with the same input', () => {
    expect(formatTrialExpiry(EXPIRES)).toBe(formatTrialExpiry(EXPIRES))
  })
})

describe('entitlement presentation', () => {
  it('describes an active trial with days and an expiry sentence', () => {
    expect(presentEntitlement('pro', summary())).toEqual({
      planName: 'Pro',
      planLabel: 'Pro trial',
      detail: '7 hari tersisa',
      expiryNote: 'Akses Pro berakhir pada 4 Januari.',
    })
  })

  it('is deterministic for the same injected clock-derived summary', () => {
    const input = summary({ trialDaysRemaining: 3 })
    expect(presentEntitlement('pro', input)).toEqual(
      presentEntitlement('pro', { ...input }),
    )
  })

  it('shows no trial copy when an admin grant governs the plan', () => {
    expect(
      presentEntitlement(
        'pro',
        summary({ source: 'admin', adminGranted: true }),
      ),
    ).toMatchObject({ planLabel: 'Pro', detail: null, expiryNote: null })
  })

  it('shows no trial copy for an admin grant even while the trial row is active', () => {
    const presentation = presentEntitlement(
      'pro',
      summary({ source: 'admin', adminGranted: true, trialActive: true }),
    )
    expect(presentation.detail).toBeNull()
    expect(presentation.expiryNote).toBeNull()
    expect(presentation.planLabel).toBe('Pro')
  })

  it('shows no trial copy for a paid package with a stale active trial row', () => {
    const presentation = presentEntitlement(
      'pro',
      summary({ source: 'paid', trialActive: true }),
    )
    expect(presentation.detail).toBeNull()
    expect(presentation.expiryNote).toBeNull()
  })

  it('reports an ended trial once the account returns to Free', () => {
    expect(
      presentEntitlement(
        'free',
        summary({ source: 'free', trialActive: false, trialExpired: true }),
      ),
    ).toEqual({
      planName: 'Free',
      planLabel: 'Free',
      detail: 'Pro trial telah berakhir.',
      expiryNote: null,
    })
  })

  it('renders a plain plan for accounts without any entitlement', () => {
    expect(presentEntitlement('free', null)).toEqual({
      planName: 'Free',
      planLabel: 'Free',
      detail: null,
      expiryNote: null,
    })
  })
})
