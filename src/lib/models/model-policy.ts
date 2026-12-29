import type { PlanId } from '../pricing/plans'

export const MODEL_TIERS = ['basic', 'standard', 'advanced', 'premium'] as const

export type ModelTier = (typeof MODEL_TIERS)[number]

export interface ModelTierPolicy {
  id: ModelTier
  label: string
  bars: 1 | 2 | 3 | 4
  creditCost: number
  allowedPlans: readonly PlanId[]
  audience: string
  premiumOnly: boolean
}

export const MODEL_TIER_THRESHOLDS = {
  basicMaxExclusive: 20,
  standardMaxExclusive: 30,
  advancedMaxInclusive: 40,
} as const

export const MODEL_TIER_POLICY: Record<ModelTier, ModelTierPolicy> = {
  basic: {
    id: 'basic',
    label: 'Basic',
    bars: 1,
    creditCost: 3,
    allowedPlans: ['free', 'pro', 'ultra'],
    audience: 'Semua paket',
    premiumOnly: false,
  },
  standard: {
    id: 'standard',
    label: 'Standard',
    bars: 2,
    creditCost: 5,
    allowedPlans: ['free', 'pro', 'ultra'],
    audience: 'Semua paket',
    premiumOnly: false,
  },
  advanced: {
    id: 'advanced',
    label: 'Advanced',
    bars: 3,
    creditCost: 10,
    allowedPlans: ['free', 'pro', 'ultra'],
    audience: 'Semua paket',
    premiumOnly: false,
  },
  premium: {
    id: 'premium',
    label: 'Premium',
    bars: 4,
    creditCost: 20,
    allowedPlans: ['pro', 'ultra'],
    audience: 'Pro dan Ultra',
    premiumOnly: true,
  },
}

export function isValidIntelligenceIndex(
  value: number | null | undefined,
): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

export function modelTierForIndex(
  intelligenceIndex: number | null | undefined,
): ModelTier | null {
  if (!isValidIntelligenceIndex(intelligenceIndex)) return null
  if (intelligenceIndex < MODEL_TIER_THRESHOLDS.basicMaxExclusive) {
    return 'basic'
  }
  if (intelligenceIndex < MODEL_TIER_THRESHOLDS.standardMaxExclusive) {
    return 'standard'
  }
  if (intelligenceIndex <= MODEL_TIER_THRESHOLDS.advancedMaxInclusive) {
    return 'advanced'
  }
  return 'premium'
}

export function modelTierPolicyForIndex(
  intelligenceIndex: number | null | undefined,
): ModelTierPolicy | null {
  const tier = modelTierForIndex(intelligenceIndex)
  return tier === null ? null : MODEL_TIER_POLICY[tier]
}

export function barsForIntelligenceIndex(
  intelligenceIndex: number | null | undefined,
): 1 | 2 | 3 | 4 | null {
  return modelTierPolicyForIndex(intelligenceIndex)?.bars ?? null
}

export function creditCostForIntelligenceIndex(
  intelligenceIndex: number | null | undefined,
): number | null {
  return modelTierPolicyForIndex(intelligenceIndex)?.creditCost ?? null
}

export function modelTierLabel(tier: ModelTier | null | undefined): string {
  return tier === null || tier === undefined
    ? 'Belum ditentukan'
    : MODEL_TIER_POLICY[tier].label
}

export function modelTierAudience(tier: ModelTier | null | undefined): string {
  return tier === null || tier === undefined
    ? ''
    : MODEL_TIER_POLICY[tier].audience
}

export function modelTierAllowsPlan(tier: ModelTier, planId: PlanId): boolean {
  return MODEL_TIER_POLICY[tier].allowedPlans.includes(planId)
}

export function creditTierForModelTier(
  tier: ModelTier,
): 'economy' | 'balanced' | 'premium' {
  if (tier === 'basic') return 'economy'
  if (tier === 'premium') return 'premium'
  return 'balanced'
}

export function modelTierForLegacyBars(
  bars: number | null | undefined,
): ModelTier {
  if (bars === null || bars === undefined || bars <= 1) return 'basic'
  if (bars === 2) return 'standard'
  if (bars === 3) return 'advanced'
  return 'premium'
}

export interface LegacyPolicyInput {
  intelligenceIndex: number | null | undefined
  accessMode?: string | null
  creditCostConfigured?: boolean | null
  creditCostMin?: number | null
  creditCostMax?: number | null
  creditTier?: string | null
}

export interface ResolvedModelPolicy {
  tier: ModelTier | null
  policy: ModelTierPolicy | null
  bars: 1 | 2 | 3 | 4 | null
  creditCost: number | { min: number; max: number } | null
  accessClass: 'standard' | 'premium' | null
  premiumOnly: boolean
  legacy: boolean
  resolved: boolean
}

function legacyAccessClass(
  input: Pick<LegacyPolicyInput, 'accessMode' | 'creditTier'>,
): 'standard' | 'premium' | null {
  if (input.accessMode === 'premium') return 'premium'
  if (input.accessMode === 'standard') return 'standard'
  if (input.accessMode === undefined && input.creditTier !== undefined) {
    return input.creditTier === 'premium' ? 'premium' : 'standard'
  }
  return null
}

function legacyCreditCost(
  input: Pick<
    LegacyPolicyInput,
    'creditCostConfigured' | 'creditCostMin' | 'creditCostMax'
  >,
): number | { min: number; max: number } | null {
  if (input.creditCostConfigured === false) return null
  const min = input.creditCostMin
  const max = input.creditCostMax
  if (
    typeof min !== 'number' ||
    typeof max !== 'number' ||
    !Number.isFinite(min) ||
    !Number.isFinite(max) ||
    min < 0 ||
    max < min
  ) {
    return null
  }
  return min === max ? min : { min, max }
}

/**
 * Resolves the active policy from the authoritative Intelligence Index.
 * Legacy access/credit configuration is only a transitional fallback for
 * pre-policy rows whose score has not been supplied yet. New rows are saved
 * with accessMode=auto and creditCostConfigured=false when the index is empty,
 * so they can never obtain a legacy fallback by accident.
 */
export function resolveModelPolicy(
  input: LegacyPolicyInput,
): ResolvedModelPolicy {
  const policy = modelTierPolicyForIndex(input.intelligenceIndex)
  if (policy) {
    const accessClass = policy.premiumOnly ? 'premium' : 'standard'
    return {
      tier: policy.id,
      policy,
      bars: policy.bars,
      creditCost: policy.creditCost,
      accessClass,
      premiumOnly: policy.premiumOnly,
      legacy: false,
      resolved: true,
    }
  }

  const accessClass = legacyAccessClass(input)
  const creditCost = legacyCreditCost(input)
  if (accessClass !== null && creditCost !== null) {
    return {
      tier: null,
      policy: null,
      bars: null,
      creditCost,
      accessClass,
      premiumOnly: accessClass === 'premium',
      legacy: true,
      resolved: true,
    }
  }

  return {
    tier: null,
    policy: null,
    bars: null,
    creditCost: null,
    accessClass: null,
    premiumOnly: false,
    legacy: false,
    resolved: false,
  }
}

export function numericCreditCost(
  cost: number | { min: number; max: number } | null | undefined,
): number | null {
  if (cost === null || cost === undefined) return null
  return typeof cost === 'number' ? cost : cost.max
}
