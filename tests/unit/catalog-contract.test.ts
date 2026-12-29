import { describe, expect, it } from 'vitest'
import {
  type CatalogSeedRow,
  catalogEntryDtoSchema,
  catalogHistoryLabelSchema,
  toCatalogEntryDto,
} from '../../src/lib/models/catalog-contract'

const seedRow: CatalogSeedRow = {
  id: 'cx/gpt-5.6-sol',
  routerModelId: 'cx/gpt-5.6-sol',
  displayName: 'GPT 5.6 Sol',
  provider: 'codex',
  vendor: 'OpenAI',
  description: 'legacy description',
  iconKey: 'openai',
  intelligenceLevel: 4,
  intelligenceScore: 96,
  intelligenceBars: 4,
  intelligenceIndex: 45.5,
  benchmarkSourceUrl: 'https://artificialanalysis.ai/models',
  benchmarkVersion: '2026-12',
  benchmarkVerifiedAt: '2026-12-20',
  confidence: 'high',
  evaluationNotes: null,
  lastEvaluated: '2026-09-09',
  creditCostMin: 15,
  creditCostMax: 15,
  creditCostConfigured: true,
  creditTier: 'premium',
  accessMode: 'auto',
  capabilityStatus: {
    text: 'supported',
    vision: 'supported',
    reasoning: 'supported',
    tools: 'supported',
    structuredOutput: 'supported',
    files: 'supported',
  },
  capabilities: {
    text: true,
    vision: true,
    files: true,
    tools: true,
    reasoning: true,
    structuredOutput: true,
  },
  searchAliases: ['gpt-5.6-sol', 'openai'],
  contextWindow: 400000,
  maxOutput: 128000,
  pricingInput: null,
  pricingOutput: null,
  category: 'flagship-reasoning',
  speedClass: 'medium',
  routingProfile: 'coding',
  routingPriority: 1,
  isVirtual: false,
  evaluationStatus: 'legacy',
  evaluationSuiteVersion: null,
  evidenceRef: null,
  visionStatus: 'supported',
  visionEvidence: null,
  provenance: 'legacy-registry-2026-09',
  observedAt: '2026-09-09',
  status: 'active',
  disabledReason: null,
  retiredAt: null,
}

describe('catalog DTO boundary', () => {
  it('omits credit cost for unconfigured models', () => {
    const pending = toCatalogEntryDto({
      ...seedRow,
      evaluationStatus: 'pending',
      creditCostConfigured: false,
    })
    expect(catalogEntryDtoSchema.safeParse(pending).success).toBe(true)
    expect(pending.creditCost).toBeNull()
  })

  it('returns configured credit for an admin-managed pending model', () => {
    const pending = toCatalogEntryDto({ ...seedRow, evaluationStatus: 'pending' })
    expect(catalogEntryDtoSchema.safeParse(pending).success).toBe(true)
    expect(pending.creditCost).toBe(15)
  })

  it('maps a catalog row to a safe DTO without secrets or internal notes', () => {
    const dto = toCatalogEntryDto(seedRow)
    expect(catalogEntryDtoSchema.safeParse(dto).success).toBe(true)
    expect(Object.keys(dto).sort()).toEqual(
      [
        'accessClass',
        'accessMode',
        'aliasIds',
        'benchmark',
        'capabilities',
        'capabilityStatus',
        'confidence',
        'creditCost',
        'creditTier',
        'description',
        'disabledReason',
        'displayName',
        'evaluationStatus',
        'iconKey',
        'id',
        'intelligenceBars',
        'intelligenceIndex',
        'intelligenceLevel',
        'intelligenceScore',
        'isActive',
        'isDefault',
        'metadata',
        'provider',
        'routerModelId',
        'searchAliases',
        'status',
        'vendor',
        'visionStatus',
      ].sort(),
    )
    expect(JSON.stringify(dto)).not.toContain('evaluationNotes')
    expect(JSON.stringify(dto)).not.toContain('provenance')
  })

  it('derives five intelligence bars and strict premium classification', () => {
    const atThreshold = toCatalogEntryDto({
      ...seedRow,
      intelligenceIndex: 40,
      accessMode: 'auto',
    })
    expect(atThreshold.intelligenceBars).toBe(4)
    expect(atThreshold.accessClass).toBe('standard')

    const aboveThreshold = toCatalogEntryDto({
      ...seedRow,
      intelligenceIndex: 40.01,
      accessMode: 'auto',
    })
    expect(aboveThreshold.accessClass).toBe('premium')

    const zero = toCatalogEntryDto({
      ...seedRow,
      intelligenceIndex: 0,
      accessMode: 'auto',
    })
    expect(zero.intelligenceBars).toBe(0)
    expect(zero.accessClass).toBe('standard')

    const unknown = toCatalogEntryDto({
      ...seedRow,
      intelligenceIndex: null,
      accessMode: 'auto',
    })
    expect(unknown.intelligenceBars).toBeNull()
    expect(unknown.accessClass).toBeNull()

    const manual = toCatalogEntryDto({
      ...seedRow,
      intelligenceIndex: 80,
      accessMode: 'standard',
    })
    expect(manual.accessClass).toBe('standard')
  })

  it('rejects a DTO carrying an unexpected credential field', () => {
    const parsed = catalogEntryDtoSchema.safeParse({
      ...toCatalogEntryDto(seedRow),
      apiKey: 'secret',
    })
    expect(parsed.success).toBe(false)
  })

  it('keeps retired models in the historical label contract', () => {
    const label = {
      id: seedRow.id,
      displayName: seedRow.displayName,
      routerModelId: seedRow.routerModelId,
      status: 'retired' as const,
    }
    expect(catalogHistoryLabelSchema.safeParse(label).success).toBe(true)
    expect(
      catalogHistoryLabelSchema.safeParse({ ...label, status: 'active' })
        .success,
    ).toBe(true)
  })
})
