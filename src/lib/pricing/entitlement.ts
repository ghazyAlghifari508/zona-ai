import {
  type AccessClass,
  legacyAccessClassFromTier,
} from '../models/access-classification'
import {
  type ModelTier,
  modelTierAllowsPlan,
  modelTierForIndex,
} from '../models/model-policy'
import { ZonaApiError } from '../utils/errors'
import { hasPremiumAccess, type PlanId } from './plans'

/**
 * Minimal shape shared by the public catalog DTO and the chat catalog entry.
 * Premium access is a package entitlement; the effective access class comes
 * from the canonical registry classification.
 */
export interface EntitlementModel {
  id: string
  displayName: string
  vendor: string
  provider: string
  creditTier: string
  modelTier?: ModelTier | null
  intelligenceIndex?: number | null
  accessClass?: AccessClass | null
  iconKey?: string | null
  isDefault?: boolean
  isActive?: boolean
  status?: 'active' | 'inactive' | 'retired'
  creditCost?: number | { min: number; max: number } | null
  capabilities?: { text: boolean; vision: boolean; files: boolean }
}

function accessClassOf(entry: {
  accessClass?: AccessClass | null
  creditTier?: string
}): AccessClass | null {
  if (entry.accessClass !== undefined) return entry.accessClass
  if (entry.creditTier === undefined) return null
  return legacyAccessClassFromTier(entry.creditTier)
}

function modelTierOf(entry: {
  modelTier?: ModelTier | null
  intelligenceIndex?: number | null
}): ModelTier | null {
  if (entry.modelTier !== undefined) return entry.modelTier
  return modelTierForIndex(entry.intelligenceIndex)
}

export function isPremiumModel(entry: {
  modelTier?: ModelTier | null
  intelligenceIndex?: number | null
  accessClass?: AccessClass | null
  creditTier?: string
}): boolean {
  const tier = modelTierOf(entry)
  if (tier !== null) return tier === 'premium'
  if (entry.modelTier !== undefined) return accessClassOf(entry) === 'premium'
  return accessClassOf(entry) === 'premium'
}

/** A premium model that is actually purchasable/usable, not merely listed. */
export function isShowcaseModel(entry: EntitlementModel): boolean {
  if (entry.isDefault === true) return false
  if (!isPremiumModel(entry)) return false
  if (entry.isActive === false) return false
  if (entry.status !== undefined && entry.status !== 'active') return false
  if (entry.creditCost === null) return false
  if (entry.capabilities && !entry.capabilities.text) return false
  return true
}

export function isEntitledToModel(
  planId: PlanId,
  entry: {
    modelTier?: ModelTier | null
    intelligenceIndex?: number | null
    accessClass?: AccessClass | null
    creditTier?: string
  },
): boolean {
  const tier = modelTierOf(entry)
  if (tier !== null) return modelTierAllowsPlan(tier, planId)
  if (entry.modelTier === null && entry.accessClass === null) return false
  return !isPremiumModel(entry) || hasPremiumAccess(planId)
}

/**
 * Server-side gate shared by every inference entry point. Throws a typed
 * 403 before any upstream request or credit deduction when a free account
 * asks for a premium model.
 */
export function assertModelEntitlement(
  planId: PlanId,
  model: {
    modelTier?: ModelTier | null
    intelligenceIndex?: number | null
    accessClass?: AccessClass | null
    creditTier?: string
    displayName?: string
  },
): void {
  if (isEntitledToModel(planId, model)) return
  throw new ZonaApiError(
    model.displayName
      ? `Model ${model.displayName} hanya tersedia untuk paket Pro atau Ultra.`
      : 'Model ini hanya tersedia untuk paket Pro atau Ultra.',
    'ERR-022',
    403,
    false,
  )
}

export interface PremiumModelGroup {
  vendor: string
  provider: string
  iconKey?: string | null
  models: Array<{ id: string; displayName: string; iconKey: string | null }>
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
      iconKey: entry.iconKey ?? null,
      models: [],
    }
    group.models.push({
      id: entry.id,
      displayName: entry.displayName,
      iconKey: entry.iconKey ?? null,
    })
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
