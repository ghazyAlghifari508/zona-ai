import { z } from 'zod'
import {
  type CompareTerminalEvent,
  planCompareTerminal,
} from '../ai/compare-terminal'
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

const terminalPartSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('finish'), finishReason: z.string() }),
  z.object({ type: z.literal('error') }),
  z.object({ type: z.literal('abort') }),
])

const generationErrorEvent = {
  type: 'generation-error',
  error: 'Model gagal merespons.',
  code: 'ERR-001',
} as const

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
      let hasText = false
      let terminal: CompareTerminalEvent | null = null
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
            if (delta) {
              hasText ||= delta.trim().length > 0
              send({ type: 'text-delta', delta })
            }
            continue
          }
          const terminalPart = terminalPartSchema.safeParse(value)
          if (terminalPart.success) {
            const part = terminalPart.data
            if (part.type !== 'finish' || part.finishReason === 'error') {
              terminal = generationErrorEvent
            } else {
              terminal ??= planCompareTerminal({
                settlement:
                  hasText || specCount > 0 || visualCount > 0
                    ? 'completed'
                    : 'failed',
                timedOut: false,
                finishReason: part.finishReason,
                errorMessage: generationErrorEvent.error,
              })
            }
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
        // The SDK's final callbacks can still fail after its finish part.
        if (terminal) send(terminal)
      } catch {
        // The generation callbacks settle the run and refund on failure.
        send(generationErrorEvent)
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
