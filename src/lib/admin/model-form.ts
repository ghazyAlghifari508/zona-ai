import type { ModelDiscoverySuggestion } from '../../server/core/model-discovery'
import { modelActivationBlockers } from '../models/activation'
import {
  type CapabilityStatus,
  type CapabilityStatusMap,
  type CatalogCapabilities,
  type ConfigurableCapabilityKey,
  defaultCapabilityStatus,
  legacyCapabilityStatus,
} from '../models/capabilities'
import { parseIntelligenceIndexInput } from '../models/intelligence'
import {
  type ModelTier,
  type ModelTierPolicy,
  modelTierLabel,
  modelTierPolicyForIndex,
} from '../models/model-policy'
import {
  isProviderIconKey,
  type ProviderIconKey,
  resolveProviderIconKey,
  suggestModelIdentity,
} from '../models/provider-icons'

export type ConfigurableCapabilities = Record<
  ConfigurableCapabilityKey,
  CapabilityStatus
>

export interface ModelFormState {
  displayName: string
  vendor: string
  provider: string
  iconKey: ProviderIconKey | null
  intelligenceIndex: string
  capabilities: ConfigurableCapabilities
  filesCapability: CapabilityStatus
  isActive: boolean
  legacyActive: boolean
}

export interface ModelFormSource {
  id: string
  routerModelId?: string
  name: string
  provider: string
  vendor?: string
  iconKey?: string | null
  intelligenceIndex?: number | null
  accessClass?: 'standard' | 'premium' | null
  capabilities?: CatalogCapabilities
  capabilityStatus?: CapabilityStatusMap
  visionStatus?: string
  evaluationStatus?: string
  isActive?: boolean
  status?: string
}

export interface ModelFormErrors {
  displayName?: string
  vendor?: string
  provider?: string
  intelligenceIndex?: string
}

export interface ParsedModelForm {
  displayName: string
  vendor: string
  provider: string
  iconKey: ProviderIconKey | null
  intelligenceIndex: number | null
  policy: ModelTierPolicy | null
  modelTier: ModelTier | null
  creditCost: number | null
  audience: string
  tierLabel: string
  capabilities: CapabilityStatusMap
  isActive: boolean
  errors: ModelFormErrors
  activationBlockers: string[]
}

function configurableFromStatus(
  status: CapabilityStatusMap,
): ConfigurableCapabilities {
  return {
    text: status.text,
    vision: status.vision,
    reasoning: status.reasoning,
    tools: status.tools,
    structuredOutput: status.structuredOutput,
  }
}

export function emptyModelForm(): ModelFormState {
  const status = defaultCapabilityStatus()
  return {
    displayName: '',
    vendor: '',
    provider: '',
    iconKey: null,
    intelligenceIndex: '',
    capabilities: configurableFromStatus(status),
    filesCapability: status.files,
    isActive: true,
    legacyActive: false,
  }
}

export function modelFormFromDiscovery(
  modelId: string,
  suggestion: ModelDiscoverySuggestion | null,
): ModelFormState {
  const identity = suggestModelIdentity(modelId)
  const routeProvider = modelId.includes('/')
    ? (modelId.split('/')[0]?.trim() ?? '')
    : ''
  const status = defaultCapabilityStatus()
  const fallbackProvider = routeProvider || '9router'
  return {
    ...emptyModelForm(),
    displayName: suggestion?.displayName ?? identity.displayName ?? '',
    vendor: suggestion?.vendor ?? identity.vendor ?? '',
    provider: suggestion?.provider ?? fallbackProvider,
    iconKey: suggestion?.iconKey ?? identity.iconKey ?? null,
    capabilities: configurableFromStatus(status),
    filesCapability: status.files,
  }
}

export function modelFormFromSource(source: ModelFormSource): ModelFormState {
  const fallbackStatus = legacyCapabilityStatus({
    capabilities: source.capabilities ?? {
      text: true,
      vision: false,
      files: false,
      tools: false,
      reasoning: false,
      structuredOutput: false,
    },
    visionStatus: source.visionStatus,
  })
  const status = source.capabilityStatus ?? fallbackStatus
  const iconKey = isProviderIconKey(source.iconKey)
    ? source.iconKey
    : resolveProviderIconKey({
        vendor: source.vendor,
        provider: source.provider,
        routerModelId: source.routerModelId ?? source.id,
      })
  const active =
    source.isActive ??
    (source.status !== 'inactive' && source.status !== 'retired')
  const index = source.intelligenceIndex ?? null
  const legacyActive =
    active &&
    index === null &&
    (source.evaluationStatus === 'legacy' ||
      source.evaluationStatus === 'verified' ||
      source.accessClass === 'standard' ||
      source.accessClass === 'premium')
  return {
    displayName: source.name,
    vendor: source.vendor ?? '',
    provider: source.provider,
    iconKey,
    intelligenceIndex: index === null ? '' : String(index),
    capabilities: configurableFromStatus(status),
    filesCapability: status.files,
    isActive: active,
    legacyActive,
  }
}

export function parseModelForm(form: ModelFormState): ParsedModelForm {
  const errors: ModelFormErrors = {}
  const displayName = form.displayName.trim()
  if (!displayName) errors.displayName = 'Nama model wajib diisi.'
  const vendor = form.vendor.trim()
  if (!vendor) errors.vendor = 'Provider wajib diisi.'
  const provider = form.provider.trim()
  if (!provider) errors.provider = 'Provider gateway wajib diisi.'

  const intelligence = parseIntelligenceIndexInput(form.intelligenceIndex)
  if (intelligence.error) errors.intelligenceIndex = intelligence.error
  const policy = modelTierPolicyForIndex(intelligence.value)
  const capabilities: CapabilityStatusMap = {
    text: form.capabilities.text,
    vision: form.capabilities.vision,
    reasoning: form.capabilities.reasoning,
    tools: form.capabilities.tools,
    structuredOutput: form.capabilities.structuredOutput,
    files: form.filesCapability,
  }
  const activationBlockers = modelActivationBlockers({
    capabilityStatus: capabilities,
    intelligenceIndex: intelligence.value,
    allowLegacyMissingIndex: form.legacyActive && intelligence.value === null,
  })

  return {
    displayName,
    vendor,
    provider,
    iconKey: form.iconKey,
    intelligenceIndex: intelligence.value,
    policy,
    modelTier: policy?.id ?? null,
    creditCost: policy?.creditCost ?? null,
    audience: policy?.audience ?? '',
    tierLabel: modelTierLabel(policy?.id ?? null),
    capabilities,
    isActive: form.isActive,
    errors,
    activationBlockers,
  }
}

export function hasFormErrors(errors: ModelFormErrors): boolean {
  return Object.values(errors).some(Boolean)
}

export function buildCreateModelPayload(
  form: ModelFormState,
  modelId: string,
  input: {
    contextWindow?: number | null
    maxOutput?: number | null
    reimport?: boolean
  },
) {
  const parsed = parseModelForm(form)
  return {
    modelId,
    displayName: parsed.displayName,
    vendor: parsed.vendor,
    provider: parsed.provider,
    searchAliases: [],
    iconKey: parsed.iconKey,
    intelligenceIndex: parsed.intelligenceIndex,
    capabilities: parsed.capabilities,
    isActive: parsed.isActive,
    contextWindow: input.contextWindow ?? null,
    maxOutput: input.maxOutput ?? null,
    reimport: input.reimport ?? false,
  }
}

export function buildUpdateModelPayload(form: ModelFormState, modelId: string) {
  const parsed = parseModelForm(form)
  return {
    modelId,
    displayName: parsed.displayName,
    vendor: parsed.vendor,
    provider: parsed.provider,
    iconKey: parsed.iconKey,
    intelligenceIndex: parsed.intelligenceIndex,
    capabilities: parsed.capabilities,
    isActive: parsed.isActive,
  }
}
