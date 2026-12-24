import { tool } from 'ai'
import { z } from 'zod'
import { GENERATIVE_UI_TOOL_DESCRIPTION } from './prompt'
import { type GenerativeUiSpec, validateGenerativeUiSpec } from './schema'

export const GENERATIVE_UI_TOOL_NAME = 'render_zona_ui'

export const generativeUiToolInputSchema = z
  .object({ spec: z.record(z.string(), z.unknown()) })
  .strict()

export const generativeUiTool = tool({
  description: GENERATIVE_UI_TOOL_DESCRIPTION,
  inputSchema: generativeUiToolInputSchema,
  execute: async () => ({ accepted: true }),
})

export type GenerativeUiToolInput = z.infer<typeof generativeUiToolInputSchema>

export type GenerativeUiToolSpecResult =
  | { ok: true; spec: GenerativeUiSpec }
  | { ok: false }

export function readGenerativeUiToolSpec(
  input: unknown,
): GenerativeUiToolSpecResult {
  const parsed = generativeUiToolInputSchema.safeParse(input)
  if (!parsed.success) return { ok: false }
  const validated = validateGenerativeUiSpec(parsed.data.spec)
  if (!validated.ok) return { ok: false }
  return { ok: true, spec: validated.spec }
}
