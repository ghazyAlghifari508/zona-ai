import { isArtifactSkill } from '../../lib/chat/skills'
import {
  type GenerativeUiStrategy,
  selectGenerativeUiStrategy,
} from '../../lib/generative-ui/capability'
import { logServerFailure } from '../../lib/utils/server-log'
import { getEligibleModel } from './model-catalog'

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
    return selectGenerativeUiStrategy(entry)
  } catch {
    logServerFailure('generative_ui.capability_lookup_failed')
    return 'plain-markdown'
  }
}
