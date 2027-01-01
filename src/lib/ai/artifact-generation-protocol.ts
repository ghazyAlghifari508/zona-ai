export const ARTIFACT_ASSISTANT_OPEN = '<<<ZONALLM_ASSISTANT_TEXT>>>\n'
export const ARTIFACT_BODY_OPEN = '\n<<<ZONALLM_ARTIFACT>>>\n'
export const ARTIFACT_BODY_CLOSE = '\n<<<ZONALLM_END_ARTIFACT>>>'
export const ARTIFACT_ASSISTANT_TEXT_MAX_BYTES = 16 * 1024

export type ArtifactGenerationOutput = {
  assistantText: string
  artifactText: string
}

export class ArtifactGenerationProtocolError extends Error {
  constructor(readonly code: string) {
    super('The model output did not match the artifact generation protocol.')
    this.name = 'ArtifactGenerationProtocolError'
  }
}

export function buildArtifactGenerationSystemPrompt(
  artifactInstructions: string,
): string {
  return [
    'Generate one natural assistant response and one artifact in this model call.',
    'Use the user language for the assistant response. Briefly explain the approach or intended contents. Do not claim the artifact was validated or saved.',
    'Return exactly the following envelope, with each marker on its own line. Do not add text before or after it.',
    ARTIFACT_ASSISTANT_OPEN.trimEnd(),
    '<brief, model-written response for the conversation>',
    ARTIFACT_BODY_OPEN.trim(),
    '<complete artifact payload in the required format>',
    ARTIFACT_BODY_CLOSE,
    'Keep conversational text outside the artifact section. Never copy artifact source into conversational text.',
    'Do not include these envelope markers inside the artifact.',
    '',
    artifactInstructions,
  ].join('\n')
}

export function createArtifactGenerationParser(
  onAssistantTextDelta: (delta: string) => void,
  onArtifactTextDelta: (delta: string) => void,
  maxArtifactBytes = 256 * 1024,
): {
  push(chunk: string): void
  finish(): ArtifactGenerationOutput
} {
  let buffer = ''
  let phase: 'opening' | 'assistant' | 'artifact' | 'done' = 'opening'
  let assistantText = ''
  let artifactText = ''
  let artifactBytes = 0

  const appendAssistantText = (delta: string) => {
    if (!delta) return
    assistantText += delta
    if (
      new TextEncoder().encode(assistantText).byteLength >
      ARTIFACT_ASSISTANT_TEXT_MAX_BYTES
    ) {
      throw new ArtifactGenerationProtocolError('assistant-text-oversized')
    }
    onAssistantTextDelta(delta)
  }

  const appendArtifactText = (delta: string) => {
    if (!delta) return
    artifactBytes += new TextEncoder().encode(delta).byteLength
    if (artifactBytes > maxArtifactBytes) {
      throw new ArtifactGenerationProtocolError('artifact-oversized')
    }
    artifactText += delta
    onArtifactTextDelta(delta)
  }

  const process = () => {
    while (true) {
      if (phase === 'opening') {
        const markerIndex = buffer.indexOf(ARTIFACT_ASSISTANT_OPEN)
        const bodyIndex = buffer.indexOf(ARTIFACT_BODY_OPEN)
        if (markerIndex >= 0 && (bodyIndex < 0 || markerIndex < bodyIndex)) {
          if (
            markerIndex > 0 &&
            buffer.slice(0, markerIndex).trim() &&
            buffer[markerIndex - 1] !== '\n'
          ) {
            throw new ArtifactGenerationProtocolError('unexpected-preamble')
          }
          if (
            new TextEncoder().encode(buffer.slice(0, markerIndex)).byteLength >
            ARTIFACT_ASSISTANT_TEXT_MAX_BYTES
          ) {
            throw new ArtifactGenerationProtocolError(
              'assistant-text-oversized',
            )
          }
          buffer = buffer.slice(markerIndex + ARTIFACT_ASSISTANT_OPEN.length)
          phase = 'assistant'
          continue
        }
        if (bodyIndex >= 0) {
          const preamble = buffer.slice(0, bodyIndex).trim()
          if (
            !preamble ||
            /(?:^|\n)\s*(?:```|~~~|---\s*$|#{1,6}\s|[[{])/m.test(preamble)
          ) {
            throw new ArtifactGenerationProtocolError(
              'invalid-assistant-preamble',
            )
          }
          appendAssistantText(preamble)
          buffer = buffer.slice(bodyIndex + ARTIFACT_BODY_OPEN.length)
          phase = 'artifact'
          continue
        }
        if (
          new TextEncoder().encode(buffer).byteLength >
          ARTIFACT_ASSISTANT_TEXT_MAX_BYTES + ARTIFACT_ASSISTANT_OPEN.length
        ) {
          throw new ArtifactGenerationProtocolError('missing-assistant-open')
        }
        return
      }

      if (phase === 'assistant') {
        const markerIndex = buffer.indexOf(ARTIFACT_BODY_OPEN)
        if (markerIndex >= 0) {
          appendAssistantText(buffer.slice(0, markerIndex))
          buffer = buffer.slice(markerIndex + ARTIFACT_BODY_OPEN.length)
          phase = 'artifact'
          continue
        }
        const safeLength = buffer.length - ARTIFACT_BODY_OPEN.length + 1
        if (safeLength > 0) {
          appendAssistantText(buffer.slice(0, safeLength))
          buffer = buffer.slice(safeLength)
        }
        return
      }

      if (phase === 'artifact') {
        const markerIndex = buffer.indexOf(ARTIFACT_BODY_CLOSE)
        if (markerIndex >= 0) {
          const delta = buffer.slice(0, markerIndex)
          appendArtifactText(delta)
          if (buffer.slice(markerIndex + ARTIFACT_BODY_CLOSE.length).trim()) {
            throw new ArtifactGenerationProtocolError(
              'unexpected-trailing-output',
            )
          }
          buffer = ''
          phase = 'done'
          return
        }
        const safeLength = buffer.length - ARTIFACT_BODY_CLOSE.length + 1
        if (safeLength > 0) {
          const delta = buffer.slice(0, safeLength)
          appendArtifactText(delta)
          buffer = buffer.slice(safeLength)
        }
        return
      }

      return
    }
  }

  return {
    push(chunk) {
      if (phase === 'done') {
        if (chunk.trim()) {
          throw new ArtifactGenerationProtocolError(
            'unexpected-trailing-output',
          )
        }
        return
      }
      buffer += chunk
      process()
    },
    finish() {
      process()
      if (phase === 'artifact') {
        const trimmedEnd = buffer.trimEnd()
        const closeTag = '<<<ZONALLM_END_ARTIFACT>>>'
        if (trimmedEnd.endsWith(closeTag)) {
          appendArtifactText(trimmedEnd.slice(0, -closeTag.length))
          buffer = ''
          phase = 'done'
        }
      }
      if (phase !== 'done') {
        throw new ArtifactGenerationProtocolError(
          `incomplete-envelope:${phase}`,
        )
      }
      const normalizedAssistantText = assistantText.trim()
      const normalizedArtifactText = artifactText.trim()
      if (!normalizedAssistantText) {
        throw new ArtifactGenerationProtocolError('empty-assistant-text')
      }
      if (!normalizedArtifactText) {
        throw new ArtifactGenerationProtocolError('empty-artifact')
      }
      return {
        assistantText: normalizedAssistantText,
        artifactText: normalizedArtifactText,
      }
    },
  }
}
