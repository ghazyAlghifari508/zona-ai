import {
  ARTIFACT_ASSISTANT_OPEN,
  ARTIFACT_BODY_CLOSE,
  ARTIFACT_BODY_OPEN,
} from '../../src/lib/ai/artifact-generation-protocol'
import { resolveInferenceModel } from '../../src/server/core/inference-model'
import { getPublicCatalog } from '../../src/server/core/model-catalog'

export function artifactResponseFixture(payload: string): string {
  return `${ARTIFACT_ASSISTANT_OPEN}assistant-response-fixture${ARTIFACT_BODY_OPEN}${payload}${ARTIFACT_BODY_CLOSE}`
}

export function isTitleFixtureRequest(
  options: Record<string, unknown>,
): boolean {
  return (
    typeof options.system === 'string' &&
    options.system.includes('short title shown for a chat conversation')
  )
}

export async function selectArtifactCompareModels(count: number) {
  const catalog = await getPublicCatalog()
  const models: Awaited<ReturnType<typeof resolveInferenceModel>>[] = []
  for (const entry of catalog) {
    if (entry.id === 'auto') continue
    try {
      const model = await resolveInferenceModel({
        modelId: entry.id,
        prompt: 'artifact integration fixture',
        credits: 1000,
        planId: 'pro',
      })
      if (model.cost > 0) models.push(model)
    } catch {
      continue
    }
    if (models.length === count) return models
  }
  throw new Error(
    `Artifact integration requires ${count} eligible models; found ${models.length}`,
  )
}
