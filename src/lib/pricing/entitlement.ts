import { hasPremiumAccess, type PlanId } from './plans'

/**
 * Minimal shape shared by the public catalog DTO and the chat catalog entry.
 * Premium access is a package entitlement; the model's `creditTier` is the
 * canonical classification produced by the evaluation pipeline (P1/P3).
 */
export interface EntitlementModel {
  id: string
  displayName: string
  vendor: string
  provider: string
  creditTier: string
  isActive?: boolean
  status?: 'active' | 'inactive' | 'retired'
  evaluationStatus?:
    | 'legacy'
    | 'pending'
    | 'verified'
    | 'failed'
    | 'inconclusive'
  creditCost?: number | { min: number; max: number } | null
}

export function isPremiumModel(entry: EntitlementModel): boolean {
  return entry.creditTier === 'premium'
}

/** A premium model that is actually purchasable/usable, not merely listed. */
export function isShowcaseModel(entry: EntitlementModel): boolean {
  if (!isPremiumModel(entry)) return false
  if (entry.isActive === false) return false
  if (entry.status !== undefined && entry.status !== 'active') return false
  if (
    entry.evaluationStatus === 'pending' ||
    entry.evaluationStatus === 'failed' ||
    entry.evaluationStatus === 'inconclusive'
  ) {
    return false
  }
  if (entry.creditCost === null) return false
  return true
}

export function isEntitledToModel(
  planId: PlanId,
  entry: EntitlementModel,
): boolean {
  return !isPremiumModel(entry) || hasPremiumAccess(planId)
}

export interface PremiumModelGroup {
  vendor: string
  provider: string
  models: Array<{ id: string; displayName: string }>
}

export interface PremiumShowcase {
  groups: PremiumModelGroup[]
  names: string[]
  featured: string[]
  total: number
}

/**
 * Derives the pricing showcase from the canonical catalog: deduplicated
 * developers (for logos) and the complete premium inventory (for names).
 */
export function buildPremiumShowcase(
  entries: readonly EntitlementModel[],
  options: { featuredCount?: number } = {},
): PremiumShowcase {
  const seen = new Set<string>()
  const unique = entries.filter((entry) => {
    if (!isShowcaseModel(entry) || seen.has(entry.id)) return false
    seen.add(entry.id)
    return true
  })

  const groups = new Map<string, PremiumModelGroup>()
  for (const entry of unique) {
    const vendor = entry.vendor.trim() || entry.provider
    const key = vendor.toLowerCase()
    const group = groups.get(key) ?? {
      vendor,
      provider: entry.provider,
      models: [],
    }
    group.models.push({ id: entry.id, displayName: entry.displayName })
    groups.set(key, group)
  }

  const names = unique.map((entry) => entry.displayName)
  return {
    groups: [...groups.values()],
    names,
    featured: names.slice(0, options.featuredCount ?? 4),
    total: names.length,
  }
}
