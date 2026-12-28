import { tool } from 'ai'
import { z } from 'zod'
import { GENERATIVE_UI_TOOL_DESCRIPTION } from './prompt'
import { type GenerativeUiSpec, validateGenerativeUiSpec } from './schema'

export const GENERATIVE_UI_TOOL_NAME = 'render_zona_ui'

const specPayloadSchema = z.union([
  z.record(z.string(), z.unknown()),
  z.string().max(32 * 1024),
])

function parseSpecPayload(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

export const generativeUiToolInputSchema = z
  .object({
    spec: specPayloadSchema.describe(
      'Full spec envelope: {"version":1,"id":"kebab-id","initialState":{},"derived":{},"root":{"type":"Stack","id":"root","children":[]}}',
    ),
  })
  .strict()

export const generativeUiTool = tool({
  description: GENERATIVE_UI_TOOL_DESCRIPTION,
  inputSchema: generativeUiToolInputSchema,
  execute: async (input) => {
    const result = readGenerativeUiToolSpec(input)
    return result.ok
      ? { accepted: true, id: result.spec.id }
      : { accepted: false, error: result.reason }
  },
})

export type GenerativeUiToolInput = z.infer<typeof generativeUiToolInputSchema>

export type GenerativeUiToolSpecResult =
  | { ok: true; spec: GenerativeUiSpec }
  | { ok: false; reason: string }

export function readGenerativeUiToolSpec(
  input: unknown,
): GenerativeUiToolSpecResult {
  const parsed = generativeUiToolInputSchema.safeParse(input)
  if (parsed.success) {
    const payload = parseSpecPayload(parsed.data.spec)
    if (payload === null) {
      return { ok: false, reason: 'invalid-json-string' }
    }
    const validated = validateGenerativeUiSpec(payload)
    return validated.ok
      ? { ok: true, spec: validated.spec }
      : { ok: false, reason: validated.reason }
  }
  // Some models pass the spec envelope without the { spec } wrapper.
  const direct = validateGenerativeUiSpec(parseSpecPayload(input))
  return direct.ok
    ? { ok: true, spec: direct.spec }
    : { ok: false, reason: direct.reason }
}
