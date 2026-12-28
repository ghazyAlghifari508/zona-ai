export type StreamFailure = { code: string; message: string }

const FAILURE_MESSAGE = 'Model gagal merespons.'

/**
 * Reads how a single-answer stream frame ends the run: stopped, failed, or
 * null for every frame that is not a failure or a stop.
 */
export function readStreamTerminal(
  frame: Record<string, unknown>,
): 'cancelled' | StreamFailure | null {
  if (frame.type === 'abort') return 'cancelled'
  if (frame.type === 'generation-error') {
    return {
      code: typeof frame.code === 'string' ? frame.code : 'ERR-001',
      message: typeof frame.error === 'string' ? frame.error : FAILURE_MESSAGE,
    }
  }
  // AI SDK UI message streams report failures without a taxonomy code.
  if (
    frame.type === 'error' ||
    (frame.type === 'finish' && frame.finishReason === 'error')
  ) {
    return { code: 'ERR-001', message: FAILURE_MESSAGE }
  }
  return null
}
