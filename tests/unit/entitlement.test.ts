import { describe, expect, it } from 'vitest'
import {
  assertModelEntitlement,
  buildPremiumShowcase,
  isPremiumModel,
  isShowcaseModel,
} from '../../src/lib/pricing/entitlement'
import {
  CREDIT_PACKAGE_LABELS,
  DEFAULT_PLAN_ID,
  formatPrice,
  getPlanById,
  hasPremiumAccess,
  highestPlan,
  isPlanId,
  PLAN_IDS,
  pricingPlans,
  REGISTRATION_CREDITS,
  resolvePurchase,
} from '../../src/lib/pricing/plans'

interface FixtureModel {
  id: string
  displayName: string
  vendor: string
  provider: string
  creditTier: string
  isActive?: boolean
  status?: 'active' | 'inactive' | 'retired'
  evaluationStatus?: string
  creditCost?: number | { min: number; max: number } | null
}

function model(overrides: Partial<FixtureModel> = {}): FixtureModel {
  return {
    id: 'fixture/base',
    displayName: 'Fixture Base',
    vendor: 'OpenAI',
    provider: 'codex',
    creditTier: 'balanced',
    isActive: true,
    status: 'active',
    evaluationStatus: 'verified',
    creditCost: 6,
    ...overrides,
  }
}

describe('package definitions', () => {
  it('keeps the canonical prices and credit allocations', () => {
    expect(getPlanById('free')).toMatchObject({
      priceIdr: 0,
      credits: 100,
      premiumAccess: false,
    })
    expect(getPlanById('pro')).toMatchObject({
      priceIdr: 49000,
      credits: 2000,
      premiumAccess: true,
    })
    expect(getPlanById('ultra')).toMatchObject({
      priceIdr: 149000,
      credits: 10000,
      premiumAccess: true,
    })
    expect(REGISTRATION_CREDITS).toBe(100)
    expect(DEFAULT_PLAN_ID).toBe('free')
    expect(pricingPlans.map((plan) => plan.id)).toEqual([...PLAN_IDS])
  })

  it('preserves the 12x credit package prices and allocations', () => {
    expect(resolvePurchase('pro', 'monthly')).toMatchObject({
      amountIdr: 49000,
      creditsGranted: 2000,
    })
    expect(resolvePurchase('pro', 'yearly')).toMatchObject({
      amountIdr: 470000,
      creditsGranted: 24000,
    })
    expect(resolvePurchase('ultra', 'yearly')).toMatchObject({
      amountIdr: 1430000,
      creditsGranted: 120000,
    })
    expect(CREDIT_PACKAGE_LABELS).toMatchObject({
      standard: expect.any(String),
      credit12x: expect.any(String),
    })
  })

  it('formats rupiah without decimals or spacing noise', () => {
    expect(formatPrice(0)).toBe('Rp0')
    expect(formatPrice(49000)).toBe('Rp49.000')
    expect(formatPrice(149000)).toBe('Rp149.000')
  })

  it('never downgrades an entitlement', () => {
    expect(highestPlan('ultra', 'pro')).toBe('ultra')
    expect(highestPlan('pro', 'ultra')).toBe('ultra')
    expect(highestPlan('free', 'pro')).toBe('pro')
    expect(highestPlan('free', 'free')).toBe('free')
  })

  it('gates premium access by package and validates plan ids', () => {
    expect(hasPremiumAccess('free')).toBe(false)
    expect(hasPremiumAccess('pro')).toBe(true)
    expect(hasPremiumAccess('ultra')).toBe(true)
    expect(isPlanId('pro')).toBe(true)
    expect(isPlanId('nonsense')).toBe(false)
  })
})

describe('premium model showcase', () => {
  it('classifies premium by the effective access class with tier fallback', () => {
    expect(isPremiumModel(model({ creditTier: 'premium' }))).toBe(true)
    expect(isPremiumModel(model({ creditTier: 'balanced' }))).toBe(false)
    expect(isPremiumModel(model({ creditTier: 'economy' }))).toBe(false)
    expect(
      isPremiumModel(model({ accessClass: 'standard', creditTier: 'premium' })),
    ).toBe(false)
    expect(
      isPremiumModel(model({ accessClass: 'premium', creditTier: 'balanced' })),
    ).toBe(true)
    expect(
      isPremiumModel(model({ accessClass: null, creditTier: 'premium' })),
    ).toBe(false)
  })

  it('excludes unavailable, unpriced and unconfigured models', () => {
    const premium = {
      creditTier: 'premium',
      accessClass: 'premium' as const,
      creditCost: 15,
    }
    expect(isShowcaseModel(model(premium))).toBe(true)
    expect(isShowcaseModel(model({ ...premium, isDefault: true }))).toBe(false)
    expect(isShowcaseModel(model({ ...premium, isActive: false }))).toBe(false)
    expect(isShowcaseModel(model({ ...premium, status: 'inactive' }))).toBe(
      false,
    )
    expect(isShowcaseModel(model({ ...premium, status: 'retired' }))).toBe(
      false,
    )
    expect(
      isShowcaseModel(model({ ...premium, evaluationStatus: 'pending' })),
    ).toBe(true)
    expect(
      isShowcaseModel(model({ ...premium, accessClass: null })),
    ).toBe(false)
    expect(isShowcaseModel(model({ ...premium, creditCost: null }))).toBe(false)
  })

  it('rejects premium models for free accounts before inference', () => {
    expect(() =>
      assertModelEntitlement('free', {
        creditTier: 'premium',
        displayName: 'GPT 6.2 Sol',
      }),
    ).toThrowError(/Pro atau Ultra/)
    expect(() =>
      assertModelEntitlement('free', { creditTier: 'balanced' }),
    ).not.toThrow()
    expect(() =>
      assertModelEntitlement('pro', { creditTier: 'premium' }),
    ).not.toThrow()
    expect(() =>
      assertModelEntitlement('ultra', { creditTier: 'premium' }),
    ).not.toThrow()
  })

  it('groups the complete inventory by deduplicated developer', () => {
    const showcase = buildPremiumShowcase(
      [
        model({
          id: 'cx/gpt-6.2-sol',
          displayName: 'GPT 6.2 Sol',
          vendor: 'OpenAI',
          provider: 'codex',
          creditTier: 'premium',
        }),
        model({
          id: 'cx/gpt-6.1-sol',
          displayName: 'GPT 6.1 Sol',
          vendor: 'OpenAI',
          provider: 'codex',
          creditTier: 'premium',
        }),
        model({
          id: 'ic-prod/mercury-3',
          displayName: 'Mercury 3',
          vendor: 'Inception Labs',
          provider: 'inception',
          creditTier: 'premium',
        }),
        model({
          id: 'nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
          displayName: 'Nemotron 3 Nano Omni',
          vendor: 'NVIDIA',
          provider: 'nvidia',
          creditTier: 'premium',
        }),
        model({
          id: 'nvidia/nvidia/nemotron-3.5-lightning-30b-a3b',
          displayName: 'Nemotron 3.5 Lightning',
          vendor: 'NVIDIA',
          provider: 'nvidia',
          creditTier: 'balanced',
        }),
        model({
          id: 'ag/gemini-3.8-flash-high',
          displayName: 'Gemini 3.8 Flash',
          vendor: 'Google',
          provider: 'antigravity',
          creditTier: 'premium',
          isActive: false,
        }),
      ],
      { featuredCount: 2 },
    )

    expect(showcase.total).toBe(4)
    expect(showcase.groups.map((group) => group.vendor)).toEqual([
      'OpenAI',
      'Inception Labs',
      'NVIDIA',
    ])
    expect(showcase.groups[0]?.models).toHaveLength(2)
    expect(showcase.names).toContain('Nemotron 3 Nano Omni')
    expect(showcase.names).not.toContain('Nemotron 3.5 Lightning')
    expect(showcase.names).not.toContain('Gemini 3.8 Flash')
    expect(showcase.featured).toEqual(['GPT 6.2 Sol', 'GPT 6.1 Sol'])
  })
})
