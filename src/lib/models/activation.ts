import { type AccessMode, classifyModelAccess } from './access-classification'
import type { CapabilityStatusMap } from './capabilities'

export interface ModelActivationConfig {
  capabilityStatus: CapabilityStatusMap
  accessMode: AccessMode
  intelligenceIndex: number | null
  creditCostConfigured: boolean
}

export function modelActivationBlockers(
  input: ModelActivationConfig,
): string[] {
  const blockers: string[] = []
  if (input.capabilityStatus.text !== 'supported') {
    blockers.push('Text generation harus berstatus didukung.')
  }
  if (classifyModelAccess(input.accessMode, input.intelligenceIndex) === null) {
    blockers.push(
      'Tentukan klasifikasi akses Standard atau Premium karena Intelligence Index belum diisi.',
    )
  }
  if (!input.creditCostConfigured) {
    blockers.push('Biaya kredit belum dikonfigurasi.')
  }
  return blockers
}
