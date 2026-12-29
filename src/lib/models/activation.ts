import type { AccessMode } from './access-classification'
import type { CapabilityStatusMap } from './capabilities'
import { isValidIntelligenceIndex } from './model-policy'

export interface ModelActivationConfig {
  capabilityStatus: CapabilityStatusMap
  intelligenceIndex: number | null
  allowLegacyMissingIndex?: boolean
  /** Legacy field kept for call-site compatibility; not used for activation. */
  accessMode?: AccessMode
  /** Legacy field kept for call-site compatibility; not used for activation. */
  creditCostConfigured?: boolean
}

export function modelActivationBlockers(
  input: ModelActivationConfig,
): string[] {
  const blockers: string[] = []
  if (input.capabilityStatus.text !== 'supported') {
    blockers.push('Text generation harus didukung.')
  }
  if (
    !isValidIntelligenceIndex(input.intelligenceIndex) &&
    input.allowLegacyMissingIndex !== true
  ) {
    blockers.push(
      'Isi Intelligence Index untuk menentukan tier dan biaya kredit.',
    )
  }
  return blockers
}
