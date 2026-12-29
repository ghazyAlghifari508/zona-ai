import type { ModelDiscoverySuggestion } from '../../server/core/model-discovery'
import type { AccessClass, AccessMode } from '../models/access-classification'
import {
  accessClassAudience,
  accessClassLabel,
  classifyModelAccess,
} from '../models/access-classification'
import { modelActivationBlockers } from '../models/activation'
import {
  benchmarkInputSchema,
  MAX_CREDIT_COST,
  modelCreditCostSchema,
} from '../models/admin-model-input'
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
  description: string
  iconKey: ProviderIconKey | null
  intelligenceIndex: string
  benchmarkSourceUrl: string
  benchmarkVersion: string
  benchmarkVerifiedAt: string
  accessMode: AccessMode
  capabilities: ConfigurableCapabilities
  filesCapability: CapabilityStatus
  isActive: boolean
  creditCost: string
}

export interface ModelFormSource {
  id: string
  routerModelId?: string
  name: string
  provider: string
  vendor?: string
  description?: string
  iconKey?: string | null
  intelligenceIndex?: number | null
  accessMode?: AccessMode
  accessClass?: AccessClass | null
  creditTier?: string
  capabilities?: CatalogCapabilities
  capabilityStatus?: CapabilityStatusMap
  visionStatus?: string
  benchmark?: {
    sourceUrl: string | null
    version: string | null
    verifiedAt: string | null
  }
  cost?: number | null
  isActive?: boolean
  status?: string
}

export interface ModelFormErrors {
  displayName?: string
  vendor?: string
  provider?: string
  intelligenceIndex?: string
  benchmarkSourceUrl?: string
  benchmarkVersion?: string
  benchmarkVerifiedAt?: string
  creditCost?: string
}

export interface ParsedModelForm {
  displayName: string
  vendor: string
  provider: string
  description: string
  iconKey: ProviderIconKey | null
  intelligenceIndex: number | null
  benchmarkSourceUrl: string | null
  benchmarkVersion: string | null
  benchmarkVerifiedAt: string | null
  accessMode: AccessMode
  accessClass: AccessClass | null
  capabilities: CapabilityStatusMap
  isActive: boolean
  creditCost: number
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
    description: '',
    iconKey: null,
    intelligenceIndex: '',
    benchmarkSourceUrl: '',
    benchmarkVersion: '',
    benchmarkVerifiedAt: '',
    accessMode: 'auto',
    capabilities: configurableFromStatus(status),
    filesCapability: status.files,
    isActive: true,
    creditCost: '0',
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
  const inferredAccessMode: AccessMode =
    source.accessMode ??
    (source.accessClass === 'premium' || source.creditTier === 'premium'
      ? 'premium'
      : 'standard')
  const iconKey = isProviderIconKey(source.iconKey)
    ? source.iconKey
    : resolveProviderIconKey({
        vendor: source.vendor,
        provider: source.provider,
        routerModelId: source.routerModelId ?? source.id,
      })
  return {
    displayName: source.name,
    vendor: source.vendor ?? '',
    provider: source.provider,
    description: source.description ?? '',
    iconKey,
    intelligenceIndex:
      source.intelligenceIndex === null ||
      source.intelligenceIndex === undefined
        ? ''
        : String(source.intelligenceIndex),
    benchmarkSourceUrl: source.benchmark?.sourceUrl ?? '',
    benchmarkVersion: source.benchmark?.version ?? '',
    benchmarkVerifiedAt: source.benchmark?.verifiedAt ?? '',
    accessMode: inferredAccessMode,
    capabilities: configurableFromStatus(status),
    filesCapability: status.files,
    isActive:
      source.isActive ??
      (source.status !== 'inactive' && source.status !== 'retired'),
    creditCost:
      source.cost === null || source.cost === undefined
        ? '0'
        : String(source.cost),
  }
}

export function parseModelForm(form: ModelFormState): ParsedModelForm {
  const errors: ModelFormErrors = {}
  const displayName = form.displayName.trim()
  if (!displayName) errors.displayName = 'Nama model wajib diisi.'
  const vendor = form.vendor.trim()
  if (!vendor) errors.vendor = 'Provider atau pengembang wajib diisi.'
  const provider = form.provider.trim()
  if (!provider) errors.provider = 'Provider gateway wajib diisi.'

  const intelligence = parseIntelligenceIndexInput(form.intelligenceIndex)
  if (intelligence.error) errors.intelligenceIndex = intelligence.error

  const benchmarkSourceUrl = form.benchmarkSourceUrl.trim()
  const benchmarkVersion = form.benchmarkVersion.trim()
  const benchmarkVerifiedAt = form.benchmarkVerifiedAt.trim()
  const benchmarkParsed = benchmarkInputSchema.safeParse({
    sourceUrl: benchmarkSourceUrl || null,
    version: benchmarkVersion || null,
    verifiedAt: benchmarkVerifiedAt || null,
  })
  if (!benchmarkParsed.success) {
    for (const issue of benchmarkParsed.error.issues) {
      const field = issue.path[0]
      if (field === 'sourceUrl') {
        errors.benchmarkSourceUrl =
          'URL benchmark harus HTTP atau HTTPS tanpa kredensial.'
      } else if (field === 'version') {
        errors.benchmarkVersion = 'Versi benchmark maksimal 80 karakter.'
      } else if (field === 'verifiedAt') {
        errors.benchmarkVerifiedAt = 'Tanggal verifikasi tidak valid.'
      }
    }
  }

  const creditRaw = form.creditCost.trim() === '' ? '0' : form.creditCost.trim()
  const creditNumber = Number(creditRaw)
  const creditParsed = modelCreditCostSchema.safeParse(creditNumber)
  const validCredit = creditParsed.success
  if (!validCredit) {
    errors.creditCost = `Biaya kredit harus bilangan bulat 0–${MAX_CREDIT_COST.toLocaleString('id-ID')}.`
  }

  const accessClass = classifyModelAccess(form.accessMode, intelligence.value)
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
    accessMode: form.accessMode,
    intelligenceIndex: intelligence.value,
    creditCostConfigured: validCredit,
  })

  return {
    displayName,
    vendor,
    provider,
    description: form.description.trim(),
    iconKey: form.iconKey,
    intelligenceIndex: intelligence.value,
    benchmarkSourceUrl: benchmarkSourceUrl || null,
    benchmarkVersion: benchmarkVersion || null,
    benchmarkVerifiedAt: benchmarkVerifiedAt || null,
    accessMode: form.accessMode,
    accessClass,
    capabilities,
    isActive: form.isActive,
    creditCost: validCredit ? creditNumber : 0,
    errors,
    activationBlockers,
  }
}

export function hasFormErrors(errors: ModelFormErrors): boolean {
  return Object.values(errors).some(Boolean)
}

export function classificationPreview(parsed: ParsedModelForm): {
  accessClass: AccessClass | null
  resultLabel: string
  audience: string
  summary: string
} {
  return {
    accessClass: parsed.accessClass,
    resultLabel: accessClassLabel(parsed.accessClass),
    audience: accessClassAudience(parsed.accessClass),
    summary:
      parsed.accessClass === null
        ? 'Klasifikasi belum dapat ditentukan. Pilih Standard atau Premium sebelum mengaktifkan model.'
        : `Hasil klasifikasi: ${accessClassLabel(parsed.accessClass)} — ${accessClassAudience(parsed.accessClass)}`,
  }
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
    description: parsed.description,
    searchAliases: [],
    iconKey: parsed.iconKey,
    intelligenceIndex: parsed.intelligenceIndex,
    benchmark: {
      sourceUrl: parsed.benchmarkSourceUrl,
      version: parsed.benchmarkVersion,
      verifiedAt: parsed.benchmarkVerifiedAt,
    },
    accessMode: parsed.accessMode,
    capabilities: parsed.capabilities,
    creditCost: parsed.creditCost,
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
    description: parsed.description,
    iconKey: parsed.iconKey,
    intelligenceIndex: parsed.intelligenceIndex,
    benchmark: {
      sourceUrl: parsed.benchmarkSourceUrl,
      version: parsed.benchmarkVersion,
      verifiedAt: parsed.benchmarkVerifiedAt,
    },
    accessMode: parsed.accessMode,
    capabilities: parsed.capabilities,
    creditCost: parsed.creditCost,
    isActive: parsed.isActive,
  }
}
