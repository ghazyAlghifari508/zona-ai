export type SdkFinish = {
  finalText: string
  finishReason: string | undefined
}

export type GenerationSettlement = 'completed' | 'failed'

export function settleGeneration(
  finish: SdkFinish | null,
): GenerationSettlement {
  if (finish === null || finish.finishReason === 'error') return 'failed'
  return finish.finalText.trim().length > 0 ? 'completed' : 'failed'
}
