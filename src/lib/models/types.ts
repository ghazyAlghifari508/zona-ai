import type { ModelTier } from './model-policy'

export interface ModelRegistryEntry {
  id: string
  routerModelId: string
  displayName: string
  provider: string
  vendor: string
  intelligenceLevel: 1 | 2 | 3 | 4
  intelligenceScore: number
  intelligenceBars: 1 | 2 | 3 | 4
  confidence: 'high' | 'medium' | 'low'
  evaluationNotes?: string
  lastEvaluated?: string
  description: string
  enabled: boolean
  isDefault?: boolean
  creditCost: number | { min: number; max: number }
  creditTier: string
  capabilities: {
    text: boolean
    vision: boolean
    files: boolean
    tools: boolean
    reasoning: boolean
    structuredOutput: boolean
  }
  metadata: {
    contextWindow: number | null
    maxOutput?: number
    pricing: {
      inputPerMillion: number | null
      outputPerMillion: number | null
    } | null
    category: string
    speedClass: string
  }
  routingRules?: { lightweight: string; reasoning: string; coding: string }
}

export interface ModelCatalogEntry {
  id: string
  routerModelId?: string
  displayName: string
  provider: string
  vendor: string
  description: string
  iconKey?: string | null
  intelligenceLevel: ModelRegistryEntry['intelligenceLevel']
  intelligenceScore: number
  intelligenceIndex?: number | null
  intelligenceBars?: 1 | 2 | 3 | 4 | null
  modelTier?: ModelTier | null
  confidence: ModelRegistryEntry['confidence']
  benchmark?: {
    sourceUrl: string | null
    version: string | null
    verifiedAt: string | null
  }
  accessMode?: 'auto' | 'standard' | 'premium'
  accessClass?: 'standard' | 'premium' | null
  capabilityStatus?: {
    text: 'supported' | 'unsupported' | 'unknown'
    vision: 'supported' | 'unsupported' | 'unknown'
    reasoning: 'supported' | 'unsupported' | 'unknown'
    tools: 'supported' | 'unsupported' | 'unknown'
    structuredOutput: 'supported' | 'unsupported' | 'unknown'
    files: 'supported' | 'unsupported' | 'unknown'
  }
  isDefault: boolean
  creditTier: string
  creditCost: ModelRegistryEntry['creditCost'] | null
  capabilities: ModelRegistryEntry['capabilities']
  isActive?: boolean
  disabledReason?: string | null
  status?: 'active' | 'inactive' | 'retired'
  evaluationStatus?:
    | 'legacy'
    | 'pending'
    | 'verified'
    | 'failed'
    | 'inconclusive'
  visionStatus?:
    | 'supported'
    | 'unsupported'
    | 'unverified'
    | 'inconclusive'
    | 'not-tested'
  aliasIds?: string[]
  searchAliases?: string[]
  metadata?: {
    contextWindow: number | null
    maxOutput: number | null
    pricing: {
      inputPerMillion: number | null
      outputPerMillion: number | null
    } | null
    category: string
    speedClass: string
  }
}
