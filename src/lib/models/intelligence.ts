import { z } from 'zod'
import { barsForIntelligenceIndex } from './model-policy'

export const INTELLIGENCE_BARS_MAX = 4

export const intelligenceIndexSchema = z
  .number()
  .refine(Number.isFinite, 'Intelligence Index harus berupa angka.')
  .refine((value) => value >= 0, 'Intelligence Index tidak boleh negatif.')
  .nullable()

export type IntelligenceBars = 1 | 2 | 3 | 4

export function calculateIntelligenceBars(
  intelligenceIndex: number | null | undefined,
): IntelligenceBars | null {
  return barsForIntelligenceIndex(intelligenceIndex)
}

export function formatIntelligenceBars(
  bars: number | null | undefined,
): string {
  if (bars === null || bars === undefined) return 'Belum dinilai'
  return `${bars} dari ${INTELLIGENCE_BARS_MAX} bar`
}

export function formatIntelligenceIndex(
  intelligenceIndex: number | null | undefined,
): string {
  if (intelligenceIndex === null || intelligenceIndex === undefined) {
    return 'Belum dinilai'
  }
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 2,
  }).format(intelligenceIndex)
}

export function parseIntelligenceIndexInput(raw: string): {
  value: number | null
  error: string | null
} {
  const trimmed = raw.trim()
  if (trimmed === '') return { value: null, error: null }
  if (trimmed === '-' || trimmed === '.' || trimmed === '-.') {
    return { value: null, error: 'Intelligence Index harus berupa angka.' }
  }
  const value = Number(trimmed)
  if (!Number.isFinite(value)) {
    return { value: null, error: 'Intelligence Index harus berupa angka.' }
  }
  if (value < 0) {
    return { value: null, error: 'Intelligence Index tidak boleh negatif.' }
  }
  return { value, error: null }
}
