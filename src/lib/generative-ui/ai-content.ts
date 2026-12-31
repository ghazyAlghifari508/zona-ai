import { z } from 'zod'
import { stripDocumentFenceFromText } from '../documents/fence-stream'
import type { ResponsePart } from './parts'
import {
  appendFallbackPart,
  appendTextPart,
  appendUiSpecPart,
  appendVisualFallbackPart,
  appendVisualSpecPart,
  hasUiResponsePart,
  hasVisualResponsePart,
  responseTextFromParts,
} from './parts-state'
import { GENERATIVE_UI_TOOL_NAME, readGenerativeUiToolSpec } from './tool'
import { stripLeakedToolCallMarkup } from './tool-call-leak'
import {
  readVisualizationToolSpec,
  VISUALIZATION_TOOL_NAME,
} from './visual-tool'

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
  hasVisual: boolean
  hasRenderableParts: boolean
}

export function buildResponsePartsFromAiContent(
  content: readonly unknown[] | undefined,
  fallbackText?: string,
): AssembledResponseContent {
  if ((!content || content.length === 0) && fallbackText) {
    const cleanFallback = stripDocumentFenceFromText(fallbackText)
    const parts = appendTextPart([], cleanFallback)
    return {
      parts,
      text: cleanFallback,
      hasUi: false,
      hasVisual: false,
      hasRenderableParts: parts.length > 0,
    }
  }
  let parts: ResponsePart[] = []
  for (const raw of content ?? []) {
    const text = textContentSchema.safeParse(raw)
    if (text.success) {
      const cleaned = stripLeakedToolCallMarkup(
        stripDocumentFenceFromText(text.data.text),
      )
      const hadContent = text.data.text.trim().length > 0
      if (!hadContent || cleaned.trim().length > 0) {
        parts = appendTextPart(parts, cleaned)
      }
      continue
    }
    const toolCall = toolCallContentSchema.safeParse(raw)
    if (!toolCall.success) continue
    if (toolCall.data.toolName === VISUALIZATION_TOOL_NAME) {
      const visual = readVisualizationToolSpec(toolCall.data.input)
      if (!visual.ok) {
        parts = appendVisualFallbackPart(parts)
        continue
      }
      const next = appendVisualSpecPart(parts, visual.spec)
      parts = next === parts ? appendVisualFallbackPart(parts) : next
      continue
    }
    if (toolCall.data.toolName !== GENERATIVE_UI_TOOL_NAME) continue
    const spec = readGenerativeUiToolSpec(toolCall.data.input)
    if (!spec.ok) {
      parts = appendFallbackPart(parts)
      continue
    }
    const next = appendUiSpecPart(parts, spec.spec)
    parts = next === parts ? appendFallbackPart(parts) : next
  }
  const hasUi = hasUiResponsePart(parts)
  const hasVisual = hasVisualResponsePart(parts)
  return {
    parts,
    text: responseTextFromParts(parts),
    hasUi,
    hasVisual,
    hasRenderableParts: hasUi || hasVisual,
  }
}
