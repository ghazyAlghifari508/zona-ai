import { tool } from 'ai'
import { z } from 'zod'
import { VISUALIZATION_TOOL_DESCRIPTION } from './visual-prompt'
import {
  type VisualizationSpec,
  validateVisualizationSpec,
} from './visual-schema'

export const VISUALIZATION_TOOL_NAME = 'render_zona_visual'

const visualPayloadSchema = z.union([
  z.record(z.string(), z.unknown()),
  z.string().max(32 * 1024),
])

function parseVisualPayload(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

export const visualizationToolInputSchema = z
  .object({
    spec: visualPayloadSchema.describe(
      'Full visualization envelope: {"version":1,"id":"kebab-id","kind":"svg|diagram|animation","svg|diagram|animation":{...}}',
    ),
  })
  .strict()

export const visualizationTool = tool({
  description: VISUALIZATION_TOOL_DESCRIPTION,
  inputSchema: visualizationToolInputSchema,
  execute: async (input) => {
    const result = readVisualizationToolSpec(input)
    return result.ok
      ? { accepted: true, id: result.spec.id }
      : { accepted: false, error: result.reason }
  },
})

export type VisualizationToolInput = z.infer<
  typeof visualizationToolInputSchema
>

export type VisualizationToolSpecResult =
  | { ok: true; spec: VisualizationSpec }
  | { ok: false; reason: string }

export function readVisualizationToolSpec(
  input: unknown,
): VisualizationToolSpecResult {
  const parsed = visualizationToolInputSchema.safeParse(input)
  if (parsed.success) {
    const payload = parseVisualPayload(parsed.data.spec)
    if (payload === null) {
      return { ok: false, reason: 'invalid-json-string' }
    }
    const validated = validateVisualizationSpec(payload)
    return validated.ok
      ? { ok: true, spec: validated.spec }
      : { ok: false, reason: validated.reason }
  }
  const direct = validateVisualizationSpec(parseVisualPayload(input))
  return direct.ok
    ? { ok: true, spec: direct.spec }
    : { ok: false, reason: direct.reason }
}
