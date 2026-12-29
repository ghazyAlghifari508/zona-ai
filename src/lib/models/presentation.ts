import {
  type AccessClass,
  accessClassLabel,
  legacyAccessClassFromTier,
} from './access-classification'
import { modelTierLabel } from './model-policy'
import type { ModelCatalogEntry } from './types'

export type ModelAvailability = {
  state: 'ready' | 'inactive' | 'pending' | 'unverified'
  label: string
  reason: string | null
  selectable: boolean
}

const numberFormatter = new Intl.NumberFormat('id-ID')

const CREDIT_TIER_LABELS: Record<string, string> = {
  premium: 'Premium',
  balanced: 'Seimbang',
  economy: 'Ekonomi',
  adaptive: 'Adaptif',
}

export function formatCreditTier(tier: string | null | undefined): string {
  if (!tier) return ''
  return CREDIT_TIER_LABELS[tier] ?? ''
}

export function formatContextWindowTokens(
  tokens: number | null | undefined,
): string {
  return tokens === null || tokens === undefined
    ? '—'
    : `${numberFormatter.format(tokens)} token`
}

export function hasVerifiedVision(entry: ModelCatalogEntry): boolean {
  if (entry.capabilityStatus) {
    return entry.capabilityStatus.vision === 'supported'
  }
  if (entry.visionStatus === undefined) return entry.capabilities.vision
  return entry.visionStatus === 'supported' && entry.capabilities.vision
}

export function formatModelTier(entry: {
  modelTier?: ModelCatalogEntry['modelTier']
  accessClass?: AccessClass | null
  creditTier?: string
}): string {
  if (entry.modelTier !== undefined) return modelTierLabel(entry.modelTier)
  const accessClass: AccessClass | null =
    entry.accessClass !== undefined
      ? entry.accessClass
      : legacyAccessClassFromTier(entry.creditTier ?? '')
  return accessClassLabel(accessClass)
}

export function formatAccessClass(entry: {
  modelTier?: ModelCatalogEntry['modelTier']
  accessClass?: AccessClass | null
  creditTier?: string
}): string {
  return formatModelTier(entry)
}

export function getModelAvailability(
  entry: ModelCatalogEntry,
): ModelAvailability {
  if (entry.isActive === false || entry.status === 'inactive') {
    return {
      state: 'inactive',
      label: 'Tidak tersedia',
      reason: entry.disabledReason ?? null,
      selectable: false,
    }
  }
  if (entry.status === 'retired') {
    return {
      state: 'inactive',
      label: 'Tidak tersedia',
      reason: entry.disabledReason ?? null,
      selectable: false,
    }
  }
  if (entry.capabilityStatus && entry.capabilityStatus.text !== 'supported') {
    return {
      state: 'unverified',
      label: 'Tidak mendukung teks',
      reason: null,
      selectable: false,
    }
  }
  if (entry.modelTier === null && entry.creditCost === null) {
    return {
      state: 'pending',
      label: 'Belum dinilai',
      reason: 'Isi Intelligence Index untuk menentukan tier dan biaya kredit.',
      selectable: false,
    }
  }
  if (entry.modelTier === undefined) {
    if (entry.accessMode !== undefined && entry.accessClass === null) {
      return {
        state: 'pending',
        label: 'Belum dinilai',
        reason:
          'Isi Intelligence Index untuk menentukan tier dan biaya kredit.',
        selectable: false,
      }
    }
    if (entry.evaluationStatus === 'pending') {
      return {
        state: 'pending',
        label: 'Belum dinilai',
        reason:
          'Isi Intelligence Index untuk menentukan tier dan biaya kredit.',
        selectable: false,
      }
    }
    if (
      entry.evaluationStatus === 'failed' ||
      entry.evaluationStatus === 'inconclusive'
    ) {
      return {
        state: 'unverified',
        label: 'Koneksi belum terverifikasi',
        reason: null,
        selectable: false,
      }
    }
    if (
      entry.evaluationStatus === 'verified' &&
      (entry.creditCost === null || entry.creditCost === undefined)
    ) {
      return {
        state: 'unverified',
        label: 'Koneksi belum terverifikasi',
        reason: null,
        selectable: false,
      }
    }
  }
  if (entry.creditCost === null || entry.creditCost === undefined) {
    return {
      state: 'unverified',
      label: 'Belum dikonfigurasi',
      reason: null,
      selectable: false,
    }
  }
  return { state: 'ready', label: 'Aktif', reason: null, selectable: true }
}
