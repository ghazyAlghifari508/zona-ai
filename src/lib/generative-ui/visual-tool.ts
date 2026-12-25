import { tool } from 'ai'
import { z } from 'zod'
import { VISUALIZATION_TOOL_DESCRIPTION } from './visual-prompt'
import {
  type VisualizationSpec,
  validateVisualizationSpec,
} from './visual-schema'

export const VISUALIZATION_TOOL_NAME = 'render_zona_visual'

export const visualizationToolInputSchema = z
  .object({
    spec: z
      .record(z.string(), z.unknown())
      .describe(
        'Full visualization envelope: {"version":1,"id":"kebab-id","kind":"svg|diagram|animation","svg|diagram|animation":{...}}',
      ),
  })
  .strict()

export const visualizationTool = tool({
  description: VISUALIZATION_TOOL_DESCRIPTION,
  inputSchema: visualizationToolInputSchema,
  execute: async () => ({ accepted: true }),
})

export type VisualizationToolInput = z.infer<
  typeof visualizationToolInputSchema
>

export type VisualizationToolSpecResult =
  | { ok: true; spec: VisualizationSpec }
  | { ok: false }

export function readVisualizationToolSpec(
  input: unknown,
): VisualizationToolSpecResult {
  const parsed = visualizationToolInputSchema.safeParse(input)
  if (parsed.success) {
    const validated = validateVisualizationSpec(parsed.data.spec)
    return validated.ok ? { ok: true, spec: validated.spec } : { ok: false }
  }
  const direct = validateVisualizationSpec(input)
  return direct.ok ? { ok: true, spec: direct.spec } : { ok: false }
}
