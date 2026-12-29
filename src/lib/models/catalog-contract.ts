import { z } from 'zod'
import {
  type AccessClass,
  type AccessMode,
  accessClassSchema,
  accessModeSchema,
  legacyAccessClassFromTier,
} from './access-classification'
import {
  type CapabilityStatusMap,
  type CatalogCapabilities,
  capabilitiesFromStatus,
  capabilityStatusMapSchema,
  catalogCapabilitiesSchema,
  legacyCapabilityStatus,
} from './capabilities'
import { intelligenceIndexSchema } from './intelligence'
import {
  creditTierForModelTier,
  MODEL_TIERS,
  resolveModelPolicy,
} from './model-policy'
import { type ProviderIconKey, providerIconKeySchema } from './provider-icons'

export type { CapabilityStatusMap, CatalogCapabilities } from './capabilities'
export { catalogCapabilitiesSchema }

export const catalogStatusSchema = z.enum(['active', 'inactive', 'retired'])
export const evaluationStatusSchema = z.enum([
  'legacy',
  'pending',
  'verified',
  'failed',
  'inconclusive',
])
export const visionStatusSchema = z.enum([
  'supported',
  'unsupported',
  'unverified',
  'inconclusive',
  'not-tested',
])
export const creditTierSchema = z.enum([
  'economy',
  'balanced',
  'premium',
  'adaptive',
])
export const confidenceSchema = z.enum(['high', 'medium', 'low'])
export const routingProfileSchema = z.enum([
  'lightweight',
  'coding',
  'reasoning',
  'general',
  'router',
])
export const intelligenceLevelSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
])
export const intelligenceBarsValueSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
])
export const modelIntelligenceBarsSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
])
export const modelTierSchema = z.enum(MODEL_TIERS)

const creditCostSchema = z.union([
  z.number().int().nonnegative(),
  z
    .object({
      min: z.number().int().nonnegative(),
      max: z.number().int().nonnegative(),
    })
    .strict(),
  z.null(),
])

export const catalogMetadataSchema = z
  .object({
    contextWindow: z.number().int().nullable(),
    maxOutput: z.number().int().nullable(),
    pricing: z
      .object({
        inputPerMillion: z.number().nullable(),
        outputPerMillion: z.number().nullable(),
      })
      .strict()
      .nullable(),
    category: z.string(),
    speedClass: z.string(),
  })
  .strict()

export const benchmarkMetadataDtoSchema = z
  .object({
    sourceUrl: z.string().nullable(),
    version: z.string().nullable(),
    verifiedAt: z.string().nullable(),
  })
  .strict()

export const catalogEntryDtoSchema = z
  .object({
    id: z.string().min(1),
    routerModelId: z.string().min(1),
    displayName: z.string().min(1),
    provider: z.string().min(1),
    vendor: z.string().min(1),
    description: z.string(),
    iconKey: providerIconKeySchema.nullable(),
    intelligenceLevel: intelligenceLevelSchema,
    intelligenceScore: z.number().int(),
    intelligenceIndex: intelligenceIndexSchema,
    intelligenceBars: modelIntelligenceBarsSchema.nullable(),
    modelTier: modelTierSchema.nullable(),
    confidence: confidenceSchema,
    benchmark: benchmarkMetadataDtoSchema,
    accessMode: accessModeSchema,
    accessClass: accessClassSchema.nullable(),
    creditCost: creditCostSchema,
    creditTier: creditTierSchema,
    capabilities: catalogCapabilitiesSchema,
    capabilityStatus: capabilityStatusMapSchema,
    searchAliases: z.array(z.string()),
    aliasIds: z.array(z.string()),
    evaluationStatus: evaluationStatusSchema,
    visionStatus: visionStatusSchema,
    isDefault: z.boolean(),
    isActive: z.boolean(),
    status: catalogStatusSchema,
    disabledReason: z.string().nullable(),
    metadata: catalogMetadataSchema,
  })
  .strict()

export const catalogHistoryLabelSchema = z
  .object({
    id: z.string().min(1),
    displayName: z.string().min(1),
    routerModelId: z.string().min(1),
    status: catalogStatusSchema,
  })
  .strict()

export const catalogListQuerySchema = z
  .object({
    limit: z.number().int().min(1).max(100).optional(),
    offset: z.number().int().min(0).optional(),
    includeRetired: z.boolean().optional(),
  })
  .strict()

export const catalogListPageSchema = z
  .object({
    items: catalogEntryDtoSchema.array(),
    nextOffset: z.number().int().nullable(),
  })
  .strict()

export type CatalogListQuery = z.infer<typeof catalogListQuerySchema>
export type CatalogListPage = z.infer<typeof catalogListPageSchema>
export type CatalogEntryDto = z.infer<typeof catalogEntryDtoSchema>
export type CatalogHistoryLabelDto = z.infer<typeof catalogHistoryLabelSchema>

export interface CatalogSeedRow {
  id: string
  routerModelId: string
  displayName: string
  provider: string
  vendor: string
  description: string
  iconKey: ProviderIconKey | null
  intelligenceLevel: 1 | 2 | 3 | 4
  intelligenceScore: number
  intelligenceBars: 1 | 2 | 3 | 4
  intelligenceIndex: number | null
  benchmarkSourceUrl: string | null
  benchmarkVersion: string | null
  benchmarkVerifiedAt: string | null
  confidence: 'high' | 'medium' | 'low'
  evaluationNotes: string | null
  lastEvaluated: string | null
  creditCostMin: number
  creditCostMax: number
  creditCostConfigured: boolean
  creditTier: 'economy' | 'balanced' | 'premium' | 'adaptive'
  accessMode: AccessMode
  capabilityStatus: CapabilityStatusMap
  capabilities: CatalogCapabilities
  searchAliases: string[]
  contextWindow: number | null
  maxOutput: number | null
  pricingInput: number | null
  pricingOutput: number | null
  category: string
  speedClass: string
  routingProfile: 'lightweight' | 'coding' | 'reasoning' | 'general' | 'router'
  routingPriority: number
  isVirtual: boolean
  evaluationStatus:
    | 'legacy'
    | 'pending'
    | 'verified'
    | 'failed'
    | 'inconclusive'
  evaluationSuiteVersion: string | null
  evidenceRef: string | null
  visionStatus:
    | 'supported'
    | 'unsupported'
    | 'unverified'
    | 'inconclusive'
    | 'not-tested'
  visionEvidence: string | null
  provenance: string
  observedAt: string | null
  status: 'active' | 'inactive' | 'retired'
  disabledReason: string | null
  retiredAt: string | null
}

export function toCatalogEntryDto(
  row: CatalogSeedRow,
  aliasIds: readonly string[] = [],
): CatalogEntryDto {
  const hasPricing = row.pricingInput !== null || row.pricingOutput !== null
  const capabilityStatus =
    row.capabilityStatus ??
    legacyCapabilityStatus({
      capabilities: row.capabilities,
      visionStatus: row.visionStatus,
    })
  const accessMode: AccessMode =
    row.accessMode ?? (row.creditTier === 'premium' ? 'premium' : 'standard')
  const intelligenceIndex = row.intelligenceIndex ?? null
  const resolved = resolveModelPolicy({
    intelligenceIndex,
    accessMode,
    creditCostConfigured: row.creditCostConfigured ?? true,
    creditCostMin: row.creditCostMin,
    creditCostMax: row.creditCostMax,
    creditTier: row.creditTier,
  })
  const accessClass: AccessClass | null = resolved.accessClass
  return {
    id: row.id,
    routerModelId: row.routerModelId,
    displayName: row.displayName,
    provider: row.provider,
    vendor: row.vendor,
    description: row.description,
    iconKey: row.iconKey ?? null,
    intelligenceLevel: row.intelligenceLevel,
    intelligenceScore: row.intelligenceScore,
    intelligenceIndex,
    intelligenceBars: resolved.bars,
    modelTier: resolved.tier,
    confidence: confidenceSchema.parse(row.confidence),
    benchmark: {
      sourceUrl: row.benchmarkSourceUrl ?? null,
      version: row.benchmarkVersion ?? null,
      verifiedAt: row.benchmarkVerifiedAt ?? null,
    },
    accessMode: 'auto',
    accessClass,
    creditCost: resolved.creditCost,
    creditTier: resolved.policy
      ? creditTierForModelTier(resolved.policy.id)
      : row.creditTier,
    capabilities: capabilitiesFromStatus(capabilityStatus),
    capabilityStatus,
    searchAliases: row.searchAliases,
    aliasIds: [...aliasIds],
    evaluationStatus: row.evaluationStatus,
    visionStatus: row.visionStatus,
    isDefault: row.isVirtual && row.routingProfile === 'router',
    isActive: row.status === 'active',
    status: row.status,
    disabledReason: row.disabledReason,
    metadata: {
      contextWindow: row.contextWindow,
      maxOutput: row.maxOutput,
      pricing: hasPricing
        ? {
            inputPerMillion: row.pricingInput,
            outputPerMillion: row.pricingOutput,
          }
        : null,
      category: row.category,
      speedClass: row.speedClass,
    },
  }
}

export function accessClassOfDto(
  entry: Pick<CatalogEntryDto, 'accessClass' | 'creditTier'>,
): AccessClass {
  return entry.accessClass ?? legacyAccessClassFromTier(entry.creditTier)
}
