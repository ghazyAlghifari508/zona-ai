import { isArtifactSkill } from '../lib/chat/skills'
import {
  type GenerativeUiStrategy,
  selectGenerativeUiStrategy,
} from '../lib/generative-ui/capability'
import { logServerFailure } from '../lib/utils/server-log'
import { getEligibleModel } from './core/model-catalog'

export async function resolveGenerativeUiStrategy({
  modelId,
  skillId,
}: {
  modelId: string
  skillId?: string | null
}): Promise<GenerativeUiStrategy> {
  if (isArtifactSkill(skillId ?? 'none')) return 'plain-markdown'
  try {
    const entry = await getEligibleModel(modelId)
    if (!entry) return 'plain-markdown'
    return selectGenerativeUiStrategy({
      modelId: entry.routerModelId,
      capabilities: {
        text: entry.capabilities.text,
        tools: entry.capabilities.tools,
        structuredOutput: entry.capabilities.structuredOutput,
      },
      evaluationStatus: entry.evaluationStatus,
      confidence: entry.confidence,
    })
  } catch {
    logServerFailure('generative_ui.capability_lookup_failed')
    return 'plain-markdown'
  }
}
