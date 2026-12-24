import { z } from 'zod'
import { GENERATIVE_UI_LIMITS } from './schema'
import { GENERATIVE_UI_TOOL_NAME, readGenerativeUiToolSpec } from './tool'

const textDeltaSchema = z.object({
  type: z.literal('text-delta'),
  text: z.string().optional(),
  textDelta: z.string().optional(),
})

const toolCallSchema = z.object({
  type: z.literal('tool-call'),
  toolName: z.string(),
  input: z.unknown(),
})

export function createGenerativeUiSseStream(
  fullStream: AsyncIterable<unknown>,
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const usedSpecIds = new Set<string>()
      let specCount = 0
      const send = (payload: unknown) => {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify(payload)}\n\n`),
        )
      }
      try {
        for await (const value of fullStream) {
          const textDelta = textDeltaSchema.safeParse(value)
          if (textDelta.success) {
            const delta = textDelta.data.text ?? textDelta.data.textDelta ?? ''
            if (delta) send({ type: 'text-delta', delta })
            continue
          }
          const toolCall = toolCallSchema.safeParse(value)
          if (
            !toolCall.success ||
            toolCall.data.toolName !== GENERATIVE_UI_TOOL_NAME
          ) {
            continue
          }
          const spec = readGenerativeUiToolSpec(toolCall.data.input)
          if (
            !spec.ok ||
            specCount >= GENERATIVE_UI_LIMITS.maxSpecsPerMessage ||
            usedSpecIds.has(spec.spec.id)
          ) {
            send({ type: 'ui-fallback' })
            continue
          }
          usedSpecIds.add(spec.spec.id)
          specCount += 1
          send({ type: 'ui-spec', spec: spec.spec })
        }
      } catch {
        // The generation callbacks settle the run and refund on failure.
      } finally {
        controller.close()
      }
    },
  })
}
