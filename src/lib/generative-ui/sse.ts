import { z } from 'zod'
import {
  SSE_HEARTBEAT_INTERVAL_MS,
  startSseKeepalive,
} from '../ai/sse-hardening'
import { GENERATIVE_UI_LIMITS } from './schema'
import { GENERATIVE_UI_TOOL_NAME, readGenerativeUiToolSpec } from './tool'
import { VISUALIZATION_LIMITS } from './visual-schema'
import {
  readVisualizationToolSpec,
  VISUALIZATION_TOOL_NAME,
} from './visual-tool'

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
  options: { heartbeatMs?: number } = {},
): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  let closed = false
  let stopKeepalive: (() => void) | null = null

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const usedSpecIds = new Set<string>()
      const usedVisualIds = new Set<string>()
      let specCount = 0
      let visualCount = 0
      const write = (chunk: Uint8Array) => {
        if (closed) return
        try {
          controller.enqueue(chunk)
        } catch {
          closed = true
        }
      }
      const send = (payload: unknown) => {
        write(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`))
      }

      stopKeepalive = startSseKeepalive({
        write,
        heartbeatMs: options.heartbeatMs ?? SSE_HEARTBEAT_INTERVAL_MS,
      })

      try {
        for await (const value of fullStream) {
          const textDelta = textDeltaSchema.safeParse(value)
          if (textDelta.success) {
            const delta = textDelta.data.text ?? textDelta.data.textDelta ?? ''
            if (delta) send({ type: 'text-delta', delta })
            continue
          }
          const toolCall = toolCallSchema.safeParse(value)
          if (!toolCall.success) continue
          if (toolCall.data.toolName === VISUALIZATION_TOOL_NAME) {
            const visual = readVisualizationToolSpec(toolCall.data.input)
            if (
              !visual.ok ||
              visualCount >= VISUALIZATION_LIMITS.maxSpecsPerMessage ||
              usedVisualIds.has(visual.spec.id)
            ) {
              send({ type: 'visual-fallback' })
              continue
            }
            usedVisualIds.add(visual.spec.id)
            visualCount += 1
            send({ type: 'visual-spec', spec: visual.spec })
            continue
          }
          if (toolCall.data.toolName !== GENERATIVE_UI_TOOL_NAME) continue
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
        send({
          type: 'generation-error',
          error: 'Model gagal merespons.',
          code: 'ERR-001',
        })
      } finally {
        stopKeepalive?.()
        stopKeepalive = null
        if (!closed) {
          closed = true
          try {
            controller.close()
          } catch {}
        }
      }
    },
    cancel() {
      closed = true
      stopKeepalive?.()
      stopKeepalive = null
    },
  })
}
