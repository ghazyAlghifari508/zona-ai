export type GenerativeUiStrategy =
  | 'native-tools'
  | 'structured-text'
  | 'plain-markdown'

export type GenerativeUiCapabilityEvidence = {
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

// Gateway capabilities.tools under-reports: the registry probe found working tool_calls on models flagged false. The plain-markdown fallback stays safe until G5 reconciles the flag.
export function selectGenerativeUiStrategy(
  entry: GenerativeUiCapabilityEvidence | null | undefined,
): GenerativeUiStrategy {
  if (!entry) return 'plain-markdown'
  if (!entry.capabilities.text) return 'plain-markdown'
  if (entry.evaluationStatus === 'failed' || entry.confidence === 'low') {
    return 'plain-markdown'
  }
  if (entry.capabilities.tools) return 'native-tools'
  if (entry.capabilities.structuredOutput) return 'structured-text'
  return 'plain-markdown'
}
