import { z } from 'zod'

export const ACCESS_MODES = ['auto', 'standard', 'premium'] as const
export const accessModeSchema = z.enum(ACCESS_MODES)
export type AccessMode = (typeof ACCESS_MODES)[number]

export const ACCESS_CLASSES = ['standard', 'premium'] as const
export const accessClassSchema = z.enum(ACCESS_CLASSES)
export type AccessClass = (typeof ACCESS_CLASSES)[number]

export const PREMIUM_INTELLIGENCE_THRESHOLD = 40

export function classifyModelAccess(
  accessMode: AccessMode,
  intelligenceIndex: number | null | undefined,
): AccessClass | null {
  if (accessMode === 'standard') return 'standard'
  if (accessMode === 'premium') return 'premium'
  if (
    intelligenceIndex === null ||
    intelligenceIndex === undefined ||
    !Number.isFinite(intelligenceIndex) ||
    intelligenceIndex < 0
  ) {
    return null
  }
  return intelligenceIndex > PREMIUM_INTELLIGENCE_THRESHOLD
    ? 'premium'
    : 'standard'
}

export function accessClassLabel(
  accessClass: AccessClass | null | undefined,
): string {
  if (accessClass === 'premium') return 'Premium'
  if (accessClass === 'standard') return 'Standard'
  return 'Belum ditentukan'
}

export function accessClassAudience(
  accessClass: AccessClass | null | undefined,
): string {
  if (accessClass === 'premium') return 'Pro dan Ultra'
  if (accessClass === 'standard') return 'Semua paket'
  return 'Tentukan klasifikasi akses'
}

export function accessModeLabel(accessMode: AccessMode): string {
  if (accessMode === 'auto') return 'Otomatis berdasarkan Intelligence Index'
  if (accessMode === 'premium') return 'Premium (manual)'
  return 'Standard (manual)'
}

export function legacyAccessClassFromTier(tier: string): AccessClass {
  return tier === 'premium' ? 'premium' : 'standard'
}
