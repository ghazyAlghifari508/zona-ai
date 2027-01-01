import {
  type CatalogEntryDto,
  catalogEntryDtoSchema,
  type CatalogHistoryLabelDto,
} from '../../src/lib/models/catalog-contract'
import { capabilitiesFromStatus } from '../../src/lib/models/capabilities'

function makeFixtureEntry(input: {
  id: string
  displayName: string
  provider: string
  vendor: string
  creditCost: number
  creditTier: 'economy' | 'balanced' | 'premium'
  modelTier: 'basic' | 'standard' | 'premium'
  accessMode: 'standard' | 'premium'
  accessClass: 'standard' | 'premium'
  intelligenceLevel: 1 | 2 | 3 | 4
  intelligenceScore: number
  intelligenceIndex: number
  vision?: boolean
  tools?: boolean
}): CatalogEntryDto {
  const capabilityStatus = {
    text: 'supported' as const,
    vision: input.vision ? ('supported' as const) : ('unsupported' as const),
    reasoning: 'unsupported' as const,
    tools: input.tools ? ('supported' as const) : ('unsupported' as const),
    structuredOutput: 'supported' as const,
    files: 'unsupported' as const,
  }
  return catalogEntryDtoSchema.parse({
    id: input.id,
    routerModelId: input.id,
    displayName: input.displayName,
    provider: input.provider,
    vendor: input.vendor,
    description: `${input.displayName} integration test fixture`,
    iconKey: null,
    intelligenceLevel: input.intelligenceLevel,
    intelligenceScore: input.intelligenceScore,
    intelligenceIndex: input.intelligenceIndex,
    intelligenceBars: input.intelligenceLevel,
    modelTier: input.modelTier,
    confidence: 'high',
    benchmark: { sourceUrl: null, version: null, verifiedAt: null },
    accessMode: input.accessMode,
    accessClass: input.accessClass,
    creditCost: input.creditCost,
    creditTier: input.creditTier,
    capabilities: capabilitiesFromStatus(capabilityStatus),
    capabilityStatus,
    searchAliases: [],
    aliasIds: [],
    evaluationStatus: 'verified',
    visionStatus: input.vision ? 'supported' : 'unsupported',
    isDefault: false,
    isActive: true,
    status: 'active',
    disabledReason: null,
    metadata: {
      contextWindow: 128_000,
      maxOutput: 8_192,
      pricing: { inputPerMillion: 0, outputPerMillion: 0 },
      category: 'general',
      speedClass: 'fast',
    },
  })
}

export const INTEGRATION_CATALOG_FIXTURES: ReadonlyMap<string, CatalogEntryDto> =
  new Map([
    [
      'gcli/grok-4.7',
      makeFixtureEntry({
        id: 'gcli/grok-4.7',
        displayName: 'Grok 4.7 (Fixture)',
        provider: 'gcli',
        vendor: 'xai',
        creditCost: 6,
        creditTier: 'balanced',
        modelTier: 'standard',
        accessMode: 'standard',
        accessClass: 'standard',
        intelligenceLevel: 3,
        intelligenceScore: 72,
        intelligenceIndex: 72,
      }),
    ],
    [
      'cx/gpt-6.2-sol',
      makeFixtureEntry({
        id: 'cx/gpt-6.2-sol',
        displayName: 'GPT 6.2 Sol (Fixture)',
        provider: 'cx',
        vendor: 'openai',
        creditCost: 15,
        creditTier: 'premium',
        modelTier: 'premium',
        accessMode: 'premium',
        accessClass: 'premium',
        intelligenceLevel: 4,
        intelligenceScore: 92,
        intelligenceIndex: 92,
        vision: true,
        tools: false,
      }),
    ],
    [
      'tokenharbor/mimo-v2.6-flash:free',
      makeFixtureEntry({
        id: 'tokenharbor/mimo-v2.6-flash:free',
        displayName: 'MiMo v2.6 Flash (Fixture)',
        provider: 'tokenharbor',
        vendor: 'xiaomi',
        creditCost: 3,
        creditTier: 'economy',
        modelTier: 'basic',
        accessMode: 'standard',
        accessClass: 'standard',
        intelligenceLevel: 2,
        intelligenceScore: 55,
        intelligenceIndex: 55,
      }),
    ],
    [
      'gh/gpt-4.1',
      makeFixtureEntry({
        id: 'gh/gpt-4.1',
        displayName: 'GPT-4.1 (Fixture)',
        provider: 'gh',
        vendor: 'openai',
        creditCost: 3,
        creditTier: 'balanced',
        modelTier: 'standard',
        accessMode: 'standard',
        accessClass: 'standard',
        intelligenceLevel: 3,
        intelligenceScore: 78,
        intelligenceIndex: 78,
        vision: true,
        tools: true,
      }),
    ],
  ])

export function getFixtureEligibleModel(
  modelId: string,
): CatalogEntryDto | null {
  return INTEGRATION_CATALOG_FIXTURES.get(modelId.trim()) ?? null
}

export function findFixtureHistoricalModelLabel(
  modelId: string,
): CatalogHistoryLabelDto | null {
  const entry = getFixtureEligibleModel(modelId)
  if (!entry) return null
  return {
    id: entry.id,
    displayName: entry.displayName,
    routerModelId: entry.routerModelId,
    status: entry.status,
  }
}

export function resolveFixtureAutoCandidate(input: {
  premiumAccess?: boolean
  purpose?: 'chat' | 'title'
}) {
  if (input.purpose === 'title') {
    return {
      id: 'tokenharbor/mimo-v2.6-flash:free',
      routerModelId: 'tokenharbor/mimo-v2.6-flash:free',
      cost: 3,
      tier: 'economy',
      reason: 'fixture-title',
    }
  }
  return {
    id: 'gcli/grok-4.7',
    routerModelId: 'gcli/grok-4.7',
    cost: 6,
    tier: 'balanced',
    reason: 'fixture-auto',
  }
}
