import { describe, expect, it } from 'vitest'
import {
  ENTITLEMENT_SOURCES,
  isTrialActive,
  resolveEffectivePlan,
  trialDaysRemaining,
  trialExpiresAtFrom,
} from '../../src/lib/pricing/effective-plan'
import {
  DEFAULT_PLAN_ID,
  TRIAL_CREDITS,
  TRIAL_DURATION_HOURS,
  TRIAL_PLAN_ID,
} from '../../src/lib/pricing/plans'

const START = new Date('2026-01-01T00:00:00.000Z')
const EXPIRES = new Date('2026-01-08T00:00:00.000Z')

function trial() {
  return { planId: TRIAL_PLAN_ID, expiresAt: EXPIRES }
}

describe('trial configuration', () => {
  it('keeps the trial at seven days and 300 credits, configurable in one place', () => {
    expect(TRIAL_DURATION_HOURS).toBe(168)
    expect(TRIAL_CREDITS).toBe(300)
    expect(TRIAL_PLAN_ID).toBe('pro')
    expect(ENTITLEMENT_SOURCES).toEqual(['trial', 'admin'])
  })

  it('derives the expiry from the activation instant in UTC arithmetic', () => {
    expect(trialExpiresAtFrom(START).toISOString()).toBe(
      '2026-01-08T00:00:00.000Z',
    )
    expect(
      trialExpiresAtFrom(new Date('2026-03-01T13:45:00.000Z')).getTime() -
        new Date('2026-03-01T13:45:00.000Z').getTime(),
    ).toBe(168 * 60 * 60 * 1000)
  })
})

describe('trial validity window', () => {
  it('is active strictly before expiry and inactive at the boundary', () => {
    expect(isTrialActive(trial(), new Date(EXPIRES.getTime() - 1))).toBe(true)
    expect(isTrialActive(trial(), EXPIRES)).toBe(false)
    expect(isTrialActive(trial(), new Date(EXPIRES.getTime() + 1))).toBe(false)
  })

  it('reports whole days left, rounding up so the final day reads one', () => {
    expect(trialDaysRemaining(EXPIRES, START)).toBe(7)
    expect(
      trialDaysRemaining(EXPIRES, new Date('2026-01-03T00:00:00.000Z')),
    ).toBe(5)
    expect(
      trialDaysRemaining(EXPIRES, new Date('2026-01-07T12:00:00.000Z')),
    ).toBe(1)
    expect(trialDaysRemaining(EXPIRES, EXPIRES)).toBe(0)
  })
})

describe('effective plan resolution', () => {
  it('falls back to free without any grant', () => {
    const result = resolveEffectivePlan({
      storedPlanId: DEFAULT_PLAN_ID,
      trial: null,
      adminGrant: null,
      now: START,
    })
    expect(result).toMatchObject({
      planId: 'free',
      source: 'free',
      trialActive: false,
      trialExpired: false,
      adminGranted: false,
      trialExpiresAt: null,
    })
  })

  it('grants the trial plan while the window is open', () => {
    const result = resolveEffectivePlan({
      storedPlanId: 'free',
      trial: trial(),
      adminGrant: null,
      now: new Date('2026-01-04T00:00:00.000Z'),
    })
    expect(result.planId).toBe('pro')
    expect(result.source).toBe('trial')
    expect(result.trialActive).toBe(true)
    expect(result.trialExpiresAt?.toISOString()).toBe(EXPIRES.toISOString())
    expect(result.trialExpired).toBe(false)
  })

  it('drops to free exactly at expiry and reports the trial as expired', () => {
    const result = resolveEffectivePlan({
      storedPlanId: 'free',
      trial: trial(),
      adminGrant: null,
      now: EXPIRES,
    })
    expect(result.planId).toBe('free')
    expect(result.source).toBe('free')
    expect(result.trialActive).toBe(false)
    expect(result.trialExpired).toBe(true)
    expect(result.trialExpiresAt).toBeNull()
  })

  it('never downgrades a paid entitlement when the trial expires', () => {
    const active = resolveEffectivePlan({
      storedPlanId: 'pro',
      trial: trial(),
      adminGrant: null,
      now: START,
    })
    const expired = resolveEffectivePlan({
      storedPlanId: 'pro',
      trial: trial(),
      adminGrant: null,
      now: new Date('2026-06-01T00:00:00.000Z'),
    })
    expect(active.planId).toBe('pro')
    expect(expired.planId).toBe('pro')
    expect(expired.source).toBe('paid')
  })

  it('preserves Ultra and never reduces it to Pro', () => {
    const result = resolveEffectivePlan({
      storedPlanId: 'ultra',
      trial: trial(),
      adminGrant: { planId: 'pro' },
      now: START,
    })
    expect(result.planId).toBe('ultra')
    expect(result.source).toBe('paid')
  })

  it('keeps an admin grant after the trial expires', () => {
    const during = resolveEffectivePlan({
      storedPlanId: 'free',
      trial: trial(),
      adminGrant: { planId: 'pro' },
      now: START,
    })
    const after = resolveEffectivePlan({
      storedPlanId: 'free',
      trial: trial(),
      adminGrant: { planId: 'pro' },
      now: new Date('2027-01-01T00:00:00.000Z'),
    })
    expect(during.planId).toBe('pro')
    expect(after.planId).toBe('pro')
    expect(after.source).toBe('admin')
    expect(after.adminGranted).toBe(true)
    expect(after.trialExpired).toBe(true)
    expect(after.trialActive).toBe(false)
  })

  it('grants admin Pro without inventing a trial window', () => {
    const result = resolveEffectivePlan({
      storedPlanId: 'free',
      trial: null,
      adminGrant: { planId: 'pro' },
      now: START,
    })
    expect(result).toMatchObject({
      planId: 'pro',
      source: 'admin',
      trialActive: false,
      trialExpired: false,
      trialExpiresAt: null,
      adminPlanId: 'pro',
    })
  })

  it('prefers the paid package over an equal admin grant', () => {
    const result = resolveEffectivePlan({
      storedPlanId: 'pro',
      trial: null,
      adminGrant: { planId: 'pro' },
      now: START,
    })
    expect(result.source).toBe('paid')
  })
})
