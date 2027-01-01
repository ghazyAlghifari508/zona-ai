import type { ArtifactStreamEvent } from '../ai/artifact-stream'
import { detectArtifactIntent } from '../artifacts/mentions'

export type DesignProcessingState = {
  generationId: string
  artifactId: string
  ids: string[]
} | null

export type PendingDesignClarification = {
  artifactId: string
  versionId: string
}

export function reduceDesignProcessingState(
  current: DesignProcessingState,
  event: ArtifactStreamEvent,
  activeGenerationId: string | null,
): DesignProcessingState {
  if (activeGenerationId && event.generationId !== activeGenerationId) {
    return current
  }
  if (event.clarification) {
    return current?.generationId === event.generationId ? null : current
  }
  if (event.type === 'artifact-status') {
    if (
      event.phase === 'completed' ||
      event.phase === 'failed' ||
      event.phase === 'cancelled'
    ) {
      return current?.generationId === event.generationId ? null : current
    }
    if (event.sourceArtifactId && event.designFrameIds?.length) {
      return {
        generationId: event.generationId,
        artifactId: event.sourceArtifactId,
        ids: event.designFrameIds,
      }
    }
    return current
  }
  if (event.type === 'artifact-error' || event.type === 'artifact-done') {
    return current?.generationId === event.generationId ? null : current
  }
  return current
}

export function clearDesignProcessingIfActive(
  current: DesignProcessingState,
  activeGenerationId: string | null,
): DesignProcessingState {
  if (!current) return null
  if (!activeGenerationId || current.generationId === activeGenerationId) {
    return null
  }
  return current
}

export function isDesignClarificationFollowUp(
  content: string,
  frameIds: readonly string[],
  frameNames: readonly string[] = [],
): boolean {
  const trimmed = content.trim()
  if (!trimmed) return false
  if (detectArtifactIntent(trimmed) === 'revise') return true
  const lower = trimmed.toLowerCase()
  if (
    /\b(all (?:pages|frames|screens)|all of them|entire design|every (?:page|frame|screen)|semua (?:halaman|frame|layar)|semuanya|seluruh (?:desain|halaman|frame)|page|frame|screen|halaman|layar)\b/i.test(
      lower,
    )
  ) {
    return true
  }
  return [...frameIds, ...frameNames].some((label) => {
    const normalized = label.trim().toLowerCase()
    if (!normalized) return false
    const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(
      `(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`,
      'u',
    ).test(lower)
  })
}
