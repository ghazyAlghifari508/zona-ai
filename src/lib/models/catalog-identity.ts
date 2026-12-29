import { type AccessMode, classifyModelAccess } from './access-classification'
import type { CapabilityStatusMap } from './capabilities'

export type CatalogStatus = 'active' | 'inactive' | 'retired'

export type CatalogEvaluationStatus =
  | 'legacy'
  | 'pending'
  | 'verified'
  | 'failed'
  | 'inconclusive'

export interface CatalogIdentityRow {
  id: string
  routerModelId: string
  displayName: string
  status: CatalogStatus
  evaluationStatus: CatalogEvaluationStatus
  isVirtual: boolean
  capabilities: {
    text: boolean
    vision: boolean
    files: boolean
  }
  intelligenceIndex?: number | null
  accessMode?: AccessMode
  creditCostConfigured?: boolean
  capabilityStatus?: CapabilityStatusMap
}

const AUTO_MODEL_ID = 'auto'

export function resolveCatalogIdentity<T extends CatalogIdentityRow>(
  catalog: readonly T[],
  modelId: string,
  aliases: Readonly<Record<string, string>>,
): T | null {
  const trimmed = modelId.trim()
  if (!trimmed) return null
  const canonicalId = aliases[trimmed] ?? trimmed
  return (
    catalog.find((entry) => entry.id === canonicalId) ??
    catalog.find((entry) => entry.routerModelId === canonicalId) ??
    null
  )
}

export function resolveHistoricalCatalogEntry<T extends CatalogIdentityRow>(
  catalog: readonly T[],
  modelId: string,
  aliases?: Readonly<Record<string, string>>,
): T | null {
  return resolveCatalogIdentity(catalog, modelId, aliases ?? {})
}

export function isCatalogEntryEvaluated(
  entry: CatalogIdentityRow | null | undefined,
): entry is CatalogIdentityRow {
  return (
    entry !== null &&
    entry !== undefined &&
    !entry.isVirtual &&
    (entry.evaluationStatus === 'legacy' ||
      entry.evaluationStatus === 'verified') &&
    entry.capabilities.text
  )
}

export function isCatalogEntryEligible(
  entry: CatalogIdentityRow | null | undefined,
): entry is CatalogIdentityRow {
  if (!entry || entry.isVirtual) return false
  if (entry.status !== 'active') return false
  if (entry.capabilityStatus) {
    if (entry.capabilityStatus.text !== 'supported') return false
  } else if (!entry.capabilities.text) {
    return false
  }
  if (entry.creditCostConfigured === false) return false
  if (entry.accessMode !== undefined) {
    if (
      classifyModelAccess(entry.accessMode, entry.intelligenceIndex ?? null) ===
      null
    ) {
      return false
    }
  } else if (!isCatalogEntryEvaluated(entry)) {
    return false
  }
  return true
}

export function reconcileModelPreference(
  catalog: readonly CatalogIdentityRow[],
  currentModelId: string,
  aliases: Readonly<Record<string, string>>,
): string {
  if (!currentModelId || currentModelId === AUTO_MODEL_ID) return AUTO_MODEL_ID
  const entry = resolveCatalogIdentity(catalog, currentModelId, aliases)
  return isCatalogEntryEligible(entry) ? entry.id : AUTO_MODEL_ID
}
