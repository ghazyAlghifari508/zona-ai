import { z } from 'zod'

export const ACCESS_MODES = ['auto', 'standard', 'premium'] as const
export const accessModeSchema = z.enum(ACCESS_MODES)
export type AccessMode = (typeof ACCESS_MODES)[number]

export const ACCESS_CLASSES = ['standard', 'premium'] as const
export const accessClassSchema = z.enum(ACCESS_CLASSES)
export type AccessClass = (typeof ACCESS_CLASSES)[number]

export function accessClassLabel(
  accessClass: AccessClass | null | undefined,
): string {
  if (accessClass === 'premium') return 'Premium'
  if (accessClass === 'standard') return 'Standard'
  return 'Belum ditentukan'
}

export function legacyAccessClassFromTier(tier: string): AccessClass {
  return tier === 'premium' ? 'premium' : 'standard'
}
