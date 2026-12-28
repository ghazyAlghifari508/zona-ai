import { buildResponsePartsFromAiContent } from './ai-content'
import type { ResponsePart } from './parts'

export type PartialResponseSnapshot = {
  text: string
  parts: ResponsePart[]
}

type StreamedContent =
  | { type: 'text'; text: string }
  | { type: 'tool-call'; toolName: string; input: unknown }

export type PartialResponse = {
  add(chunk: unknown): void
  /** Null when nothing worth keeping has arrived. */
  snapshot(): PartialResponseSnapshot | null
}

/**
 * Records the answer a provider has streamed so far, from AI SDK stream chunks,
 * so a run that fails or is stopped can still be persisted.
 */
export function createPartialResponse(): PartialResponse {
  const content: StreamedContent[] = []
  return {
    add(chunk) {
      if (typeof chunk !== 'object' || chunk === null || !('type' in chunk)) {
        return
      }
      if (
        chunk.type === 'text-delta' &&
        'text' in chunk &&
        typeof chunk.text === 'string'
      ) {
        const last = content.at(-1)
        if (last?.type === 'text') last.text += chunk.text
        else content.push({ type: 'text', text: chunk.text })
        return
      }
      if (
        chunk.type === 'tool-call' &&
        'toolName' in chunk &&
        typeof chunk.toolName === 'string'
      ) {
        content.push({
          type: 'tool-call',
          toolName: chunk.toolName,
          input: 'input' in chunk ? chunk.input : undefined,
        })
      }
    },
    snapshot() {
      const assembled = buildResponsePartsFromAiContent(content)
      if (!assembled.text.trim() && !assembled.hasRenderableParts) return null
      return { text: assembled.text, parts: assembled.parts }
    },
  }
}
