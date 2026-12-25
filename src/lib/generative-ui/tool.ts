import { tool } from 'ai'
import { z } from 'zod'
import { GENERATIVE_UI_TOOL_DESCRIPTION } from './prompt'
import { type GenerativeUiSpec, validateGenerativeUiSpec } from './schema'

export const GENERATIVE_UI_TOOL_NAME = 'render_zona_ui'

export const generativeUiToolInputSchema = z
  .object({
    spec: z
      .record(z.string(), z.unknown())
      .describe(
        'Full spec envelope: {"version":1,"id":"kebab-id","initialState":{},"derived":{},"root":{"type":"Stack","id":"root","children":[]}}',
      ),
  })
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
  if (parsed.success) {
    const validated = validateGenerativeUiSpec(parsed.data.spec)
    return validated.ok ? { ok: true, spec: validated.spec } : { ok: false }
  }
  // Some models pass the spec envelope without the { spec } wrapper.
  const direct = validateGenerativeUiSpec(input)
  return direct.ok ? { ok: true, spec: direct.spec } : { ok: false }
}
