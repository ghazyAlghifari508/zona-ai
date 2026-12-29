export type GenerativeUiStrategy =
  | 'native-tools'
  | 'structured-text'
  | 'plain-markdown'

export type GenerativeUiCapabilityEvidence = {
  modelId?: string
  capabilities: {
    text: boolean
    tools: boolean
    structuredOutput: boolean
  }
  evaluationStatus:
    | 'legacy'
    | 'pending'
    | 'verified'
    | 'failed'
    | 'inconclusive'
  confidence: 'high' | 'medium' | 'low'
}

export function selectGenerativeUiStrategy(
  entry: GenerativeUiCapabilityEvidence | null | undefined,
): GenerativeUiStrategy {
  if (!entry) return 'plain-markdown'
  if (!entry.capabilities.text) return 'plain-markdown'
  if (
    entry.evaluationStatus === 'failed' ||
    (entry.confidence === 'low' && entry.evaluationStatus !== 'pending')
  ) {
    return 'plain-markdown'
  }
  if (entry.capabilities.tools) return 'native-tools'
  if (entry.capabilities.structuredOutput) return 'structured-text'
  return 'plain-markdown'
}
