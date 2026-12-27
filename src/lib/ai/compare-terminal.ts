import type { GenerationSettlement } from './generation-settlement'

export type CompareTerminalEvent =
  | {
      type: 'generation-finish'
      finishReason: 'stop' | 'length' | 'tool-calls' | 'error' | 'other'
    }
  | { type: 'generation-error'; error: string; code: string }

export type CompareTerminalInput = {
  settlement: GenerationSettlement
  timedOut: boolean
  finishReason: string
  errorMessage?: string
}

const EMPTY_MESSAGE = 'Model tidak menghasilkan jawaban akhir. Coba lagi.'
export const GENERATION_TIMEOUT_MESSAGE =
  'Model tidak merespons dalam batas waktu. Coba lagi.'

function normalizeFinishReason(
  value: string,
): 'stop' | 'length' | 'tool-calls' | 'error' | 'other' {
  if (
    value === 'stop' ||
    value === 'length' ||
    value === 'tool-calls' ||
    value === 'error'
  ) {
    return value
  }
  return 'other'
}

export function planCompareFailure(
  input: Omit<CompareTerminalInput, 'settlement'>,
): { message: string; code: string } {
  if (input.timedOut) {
    return { message: GENERATION_TIMEOUT_MESSAGE, code: 'ERR-004' }
  }
  return { message: input.errorMessage ?? EMPTY_MESSAGE, code: 'ERR-001' }
}

export function planCompareTerminal(
  input: CompareTerminalInput,
): CompareTerminalEvent {
  if (input.settlement === 'completed') {
    return {
      type: 'generation-finish',
      finishReason: normalizeFinishReason(input.finishReason),
    }
  }
  if (input.timedOut) {
    return {
      type: 'generation-error',
      error: GENERATION_TIMEOUT_MESSAGE,
      code: 'ERR-004',
    }
  }
  return {
    type: 'generation-error',
    error: input.errorMessage ?? EMPTY_MESSAGE,
    code: 'ERR-001',
  }
}
