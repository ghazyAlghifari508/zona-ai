import { z } from 'zod'
import type { ResponsePart } from './parts'
import {
  appendFallbackPart,
  appendTextPart,
  appendUiSpecPart,
  hasUiResponsePart,
  responseTextFromParts,
} from './parts-state'
import { GENERATIVE_UI_TOOL_NAME, readGenerativeUiToolSpec } from './tool'

const textContentSchema = z.object({
  type: z.literal('text'),
  text: z.string(),
})

const toolCallContentSchema = z.object({
  type: z.literal('tool-call'),
  toolName: z.string(),
  input: z.unknown(),
})

export type AssembledResponseContent = {
  parts: ResponsePart[]
  text: string
  hasUi: boolean
  hasRenderableParts: boolean
}

export function buildResponsePartsFromAiContent(
  content: readonly unknown[] | undefined,
  fallbackText?: string,
): AssembledResponseContent {
  if ((!content || content.length === 0) && fallbackText) {
    const parts = appendTextPart([], fallbackText)
    return {
      parts,
      text: fallbackText,
      hasUi: false,
      hasRenderableParts: parts.length > 0,
    }
  }
  let parts: ResponsePart[] = []
  for (const raw of content ?? []) {
    const text = textContentSchema.safeParse(raw)
    if (text.success) {
      parts = appendTextPart(parts, text.data.text)
      continue
    }
    const toolCall = toolCallContentSchema.safeParse(raw)
    if (
      !toolCall.success ||
      toolCall.data.toolName !== GENERATIVE_UI_TOOL_NAME
    ) {
      continue
    }
    const spec = readGenerativeUiToolSpec(toolCall.data.input)
    if (!spec.ok) {
      parts = appendFallbackPart(parts)
      continue
    }
    const next = appendUiSpecPart(parts, spec.spec)
    parts = next === parts ? appendFallbackPart(parts) : next
  }
  return {
    parts,
    text: responseTextFromParts(parts),
    hasUi: hasUiResponsePart(parts),
    hasRenderableParts: parts.length > 0,
  }
}
