import { z } from 'zod'
import { requireAdminSession } from '../../lib/auth/admin-guard'
import { adminModelIdSchema } from '../../lib/models/admin-model-input'
import {
  type CatalogFetchFailureKind,
  fetchGatewayCatalog,
  type GatewayCatalogFetchResult,
  type GatewayModelDiscovery,
} from '../../lib/models/model-probe'
import {
  providerIconKeySchema,
  suggestModelIdentity,
} from '../../lib/models/provider-icons'
import { checkRateLimit } from '../../lib/security/rate-limit'
import { logServerFailure } from '../../lib/utils/server-log'
import { loadCatalogSnapshot } from './model-catalog'

if (typeof window !== 'undefined') {
  throw new Error('src/server/core/model-discovery.ts is server-only')
}

export const MODEL_DISCOVERY_OUTCOMES = [
  'found',
  'not_found',
  'already_registered',
  'connection_unavailable',
  'auth_failure',
  'timeout',
  'invalid_response',
  'invalid_model_id',
  'discovery_unavailable',
] as const

export const modelDiscoveryOutcomeSchema = z.enum(MODEL_DISCOVERY_OUTCOMES)
export type ModelDiscoveryOutcome = z.infer<typeof modelDiscoveryOutcomeSchema>

export const MODEL_DISCOVERY_MESSAGES: Record<ModelDiscoveryOutcome, string> = {
  found: 'Model ditemukan di 9Router.',
  not_found: 'Model tidak ditemukan di katalog 9Router.',
  already_registered: 'Model sudah terdaftar di ZonaLLM.',
  connection_unavailable:
    'Tidak dapat terhubung ke 9Router. Periksa koneksi gateway.',
  auth_failure: 'Autentikasi ke 9Router gagal. Periksa kredensial server.',
  timeout: 'Permintaan ke 9Router melewati batas waktu. Coba lagi.',
  invalid_response: 'Respons katalog 9Router tidak valid.',
  invalid_model_id: 'ID model tidak valid.',
  discovery_unavailable:
    'Katalog model 9Router sedang tidak tersedia. Coba lagi nanti.',
}

export const modelDiscoverySuggestionSchema = z
  .object({
    displayName: z.string().nullable(),
    label: z.string().nullable(),
    provider: z.string().nullable(),
    vendor: z.string().nullable(),
    iconKey: providerIconKeySchema.nullable(),
    contextWindow: z.number().int().positive().nullable(),
    maxOutput: z.number().int().positive().nullable(),
  })
  .strict()

export type ModelDiscoverySuggestion = z.infer<
  typeof modelDiscoverySuggestionSchema
>

export const modelDiscoveryExistingSchema = z
  .object({
    id: z.string().min(1),
    routerModelId: z.string().min(1),
    displayName: z.string().min(1),
    status: z.enum(['active', 'inactive', 'retired']),
    reimport: z.boolean(),
  })
  .strict()

export type ModelDiscoveryExisting = z.infer<
  typeof modelDiscoveryExistingSchema
>

export const modelDiscoveryResultSchema = z
  .object({
    outcome: modelDiscoveryOutcomeSchema,
    modelId: z.string().nullable(),
    message: z.string().min(1),
    suggestion: modelDiscoverySuggestionSchema.nullable(),
    existing: modelDiscoveryExistingSchema.nullable(),
    checkedAt: z.iso.datetime(),
  })
  .strict()

export type ModelDiscoveryResult = z.infer<typeof modelDiscoveryResultSchema>

const DISCOVERY_RATE_LIMIT = { limit: 60, windowMs: 60_000 } as const

function failureOutcome(kind: CatalogFetchFailureKind): ModelDiscoveryOutcome {
  switch (kind) {
    case 'auth_failure':
      return 'auth_failure'
    case 'timeout':
      return 'timeout'
    case 'invalid_response':
      return 'invalid_response'
    case 'connection_unavailable':
      return 'connection_unavailable'
    case 'discovery_unavailable':
      return 'discovery_unavailable'
  }
}

function result(
  outcome: ModelDiscoveryOutcome,
  input: {
    modelId?: string | null
    suggestion?: ModelDiscoverySuggestion | null
    existing?: ModelDiscoveryExisting | null
  } = {},
): ModelDiscoveryResult {
  return {
    outcome,
    modelId: input.modelId ?? null,
    message: MODEL_DISCOVERY_MESSAGES[outcome],
    suggestion: input.suggestion ?? null,
    existing: input.existing ?? null,
    checkedAt: new Date().toISOString(),
  }
}

function suggestionFor(
  modelId: string,
  entry: GatewayModelDiscovery,
): ModelDiscoverySuggestion {
  const identity = suggestModelIdentity(modelId)
  const routeProvider = modelId.includes('/')
    ? (modelId.split('/')[0]?.trim() ?? null)
    : null
  const provider = entry.provider?.trim() || routeProvider || null
  const rawLabel = entry.label?.trim() || null
  const label = rawLabel && rawLabel !== modelId ? rawLabel : null
  return {
    displayName: label ?? identity.displayName,
    label,
    provider,
    vendor: identity.vendor,
    iconKey: identity.iconKey,
    contextWindow: entry.contextWindow,
    maxOutput: entry.maxOutput,
  }
}

export interface ModelDiscoveryDeps {
  fetchCatalog?: () => Promise<GatewayCatalogFetchResult>
  lookupExisting?: (modelId: string) => Promise<{
    id: string
    routerModelId: string
    displayName: string
    status: 'active' | 'inactive' | 'retired'
  } | null>
}

async function defaultLookupExisting(modelId: string): Promise<{
  id: string
  routerModelId: string
  displayName: string
  status: 'active' | 'inactive' | 'retired'
} | null> {
  const snapshot = await loadCatalogSnapshot()
  const row = snapshot.rows.find(
    (entry) => entry.routerModelId === modelId || entry.id === modelId,
  )
  if (!row) return null
  return {
    id: row.id,
    routerModelId: row.routerModelId,
    displayName: row.displayName,
    status: row.status,
  }
}

export interface CatalogDiscoveryEvaluation {
  outcome: ModelDiscoveryOutcome
  modelId: string | null
  suggestion: ModelDiscoverySuggestion | null
  existing: ModelDiscoveryExisting | null
}

export async function evaluateModelDiscovery(
  rawModelId: unknown,
  deps: ModelDiscoveryDeps = {},
): Promise<CatalogDiscoveryEvaluation> {
  const candidate = typeof rawModelId === 'string' ? rawModelId.trim() : ''
  const parsedId = adminModelIdSchema.safeParse(candidate)
  if (!parsedId.success) {
    return {
      outcome: 'invalid_model_id',
      modelId: candidate || null,
      suggestion: null,
      existing: null,
    }
  }
  const modelId = parsedId.data

  const catalog = await (deps.fetchCatalog ?? (() => fetchGatewayCatalog()))()
  if (!catalog.ok) {
    logServerFailure(`admin.model_discovery_${catalog.kind}`)
    return {
      outcome: failureOutcome(catalog.kind),
      modelId,
      suggestion: null,
      existing: null,
    }
  }

  const entry = catalog.models.find((model) => model.id === modelId)
  if (!entry) {
    return {
      outcome: 'not_found',
      modelId,
      suggestion: null,
      existing: null,
    }
  }

  const existing = await (deps.lookupExisting ?? defaultLookupExisting)(modelId)
  if (existing && existing.status !== 'retired') {
    return {
      outcome: 'already_registered',
      modelId,
      suggestion: null,
      existing: { ...existing, reimport: false },
    }
  }

  return {
    outcome: 'found',
    modelId,
    suggestion: suggestionFor(modelId, entry),
    existing: existing
      ? { ...existing, reimport: existing.status === 'retired' }
      : null,
  }
}

export async function checkModelDiscoveryCore(
  {
    request,
    modelId,
  }: {
    request: Request
    modelId: unknown
  },
  deps: ModelDiscoveryDeps = {},
): Promise<ModelDiscoveryResult> {
  const session = await requireAdminSession(request)
  const limit = checkRateLimit({
    key: `admin-model-discovery:${session.user.id}`,
    ...DISCOVERY_RATE_LIMIT,
  })
  if (!limit.allowed) {
    return result('discovery_unavailable')
  }
  const evaluated = await evaluateModelDiscovery(modelId, deps)
  return result(evaluated.outcome, {
    modelId: evaluated.modelId,
    suggestion: evaluated.suggestion,
    existing: evaluated.existing,
  })
}
