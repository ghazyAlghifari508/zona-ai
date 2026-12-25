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

// Evidence from docs/model-capability-probe.md: gateway capabilities.tools under-reports.
const PROBE_TOOL_MODELS = new Set([
  'cx/gpt-6-luna',
  'cx/gpt-6.1-sol',
  'cx/gpt-6.1-terra',
  'cx/gpt-6.2-sol',
  'gcli/grok-4.7',
  'gh/gpt-4.1',
  'gh/gpt-4o',
  'zro-prod/zro/deepseek-v4.1-flash',
  'ic-prod/mercury-3',
  'nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
])

const PROBE_MARKDOWN_ONLY_MODELS = new Set([
  'nvidia/nvidia/nemotron-3.5-lightning-30b-a3b',
])
export function selectGenerativeUiStrategy(
  entry: GenerativeUiCapabilityEvidence | null | undefined,
): GenerativeUiStrategy {
  if (!entry) return 'plain-markdown'
  if (!entry.capabilities.text) return 'plain-markdown'
  if (entry.evaluationStatus === 'failed' || entry.confidence === 'low') {
    return 'plain-markdown'
  }
  if (entry.modelId && PROBE_MARKDOWN_ONLY_MODELS.has(entry.modelId)) {
    return 'plain-markdown'
  }
  if (entry.capabilities.tools) return 'native-tools'
  if (entry.modelId && PROBE_TOOL_MODELS.has(entry.modelId)) {
    return 'native-tools'
  }
  if (entry.capabilities.structuredOutput) return 'structured-text'
  if (entry.modelId && PROBE_TOOL_MODELS.has(entry.modelId)) {
    return 'structured-text'
  }
  return 'plain-markdown'
}
