import {
  parseReasoningStatusEvent,
  parseToolStatusEvent,
  type ReasoningStatusEvent,
  type ToolStatusEvent,
} from '../chat/response-activity'
import type { GenerativeUiSpec } from '../generative-ui/schema'
import type { VisualizationSpec } from '../generative-ui/visual-schema'
import {
  parseWebSearchStatusEvent,
  type WebSearchStatusEvent,
} from '../search/lifecycle'
import type { ArtifactStreamEvent } from './artifact-stream'

export type BaseEvent = { generationId: string; modelId: string }

export type StreamEvent =
  | (BaseEvent & {
      type: 'generation-start'
      timestamp: number
      resolvedModelId?: string
      routingReason?: string
    })
  | (BaseEvent & WebSearchStatusEvent)
  | (BaseEvent & { type: 'text-delta'; text: string })
  | (BaseEvent & { type: 'reasoning-start' })
  | (BaseEvent & { type: 'reasoning-delta'; text: string })
  | (BaseEvent & { type: 'reasoning-end' })
  | (BaseEvent & ReasoningStatusEvent)
  | (BaseEvent & ToolStatusEvent)
  | (BaseEvent & { type: 'tool-call'; toolName: string; args: unknown })
  | (BaseEvent & { type: 'ui-spec'; spec: GenerativeUiSpec })
  | (BaseEvent & { type: 'ui-fallback' })
  | (BaseEvent & { type: 'visual-spec'; spec: VisualizationSpec })
  | (BaseEvent & { type: 'visual-fallback' })
  | ArtifactStreamEvent
  | (BaseEvent & {
      type: 'source'
      sources: Array<{ title: string; url: string }>
    })
  | (BaseEvent & {
      type: 'usage'
      promptTokens: number
      completionTokens: number
      totalTokens: number
    })
  | (BaseEvent & {
      type: 'generation-finish'
      finishReason: 'stop' | 'length' | 'tool-calls' | 'error' | 'other'
    })
  | (BaseEvent & { type: 'generation-error'; error: string; code: string })
  | (BaseEvent & { type: 'abort' })

const validTypes = new Set([
  'generation-start',
  'search-status',
  'text-delta',
  'reasoning-start',
  'reasoning-delta',
  'reasoning-end',
  'reasoning-status',
  'tool-status',
  'tool-call',
  'ui-spec',
  'ui-fallback',
  'visual-spec',
  'visual-fallback',
  'artifact-status',
  'artifact-created',
  'artifact-error',
  'artifact-done',
  'source',
  'usage',
  'generation-finish',
  'generation-error',
  'abort',
])

export function parseStreamEvent(raw: unknown): StreamEvent {
  if (!raw || typeof raw !== 'object')
    throw new Error('Invalid StreamEvent: not an object')
  const r = raw as Record<string, unknown>
  if (!r.generationId || typeof r.generationId !== 'string')
    throw new Error('Invalid StreamEvent: missing generationId')
  if (!r.modelId || typeof r.modelId !== 'string')
    throw new Error('Invalid StreamEvent: missing modelId')
  if (
    !r.type ||
    typeof r.type !== 'string' ||
    !validTypes.has(r.type as string)
  )
    throw new Error('Invalid StreamEvent: invalid type')
  if (r.type === 'search-status') {
    const validated = parseWebSearchStatusEvent(raw)
    if (!validated) {
      throw new Error('Invalid StreamEvent: invalid search-status payload')
    }
    return {
      ...validated,
      generationId: r.generationId,
      modelId: r.modelId,
    }
  }
  if (r.type === 'reasoning-status') {
    const validated = parseReasoningStatusEvent(raw)
    if (!validated) {
      throw new Error('Invalid StreamEvent: invalid reasoning-status payload')
    }
    return {
      ...validated,
      generationId: r.generationId,
      modelId: r.modelId,
    }
  }
  if (r.type === 'tool-status') {
    const validated = parseToolStatusEvent(raw)
    if (!validated) {
      throw new Error('Invalid StreamEvent: invalid tool-status payload')
    }
    return {
      ...validated,
      generationId: r.generationId,
      modelId: r.modelId,
    }
  }
  return raw as StreamEvent
}

export function createMultiplexStream(
  streams: ReadableStream<StreamEvent>[],
): ReadableStream<StreamEvent> {
  const readers = streams.map((stream) => stream.getReader())
  let stopped = false

  const cancelReaders = async () => {
    if (stopped) return
    stopped = true
    await Promise.allSettled(
      readers.map(async (reader) => {
        try {
          await reader.cancel()
        } finally {
          reader.releaseLock()
        }
      }),
    )
  }

  return new ReadableStream<StreamEvent>({
    async start(controller) {
      let doneCount = 0
      try {
        await Promise.all(
          readers.map(async (reader) => {
            while (!stopped) {
              const { done, value } = await reader.read()
              if (done) break
              controller.enqueue(value)
            }
            doneCount += 1
            if (doneCount === readers.length && !stopped) {
              stopped = true
              controller.close()
              readers.forEach((item) => {
                item.releaseLock()
              })
            }
          }),
        )
      } catch (error) {
        await cancelReaders()
        controller.error(error)
      }
    },
    cancel: cancelReaders,
  })
}

export function parseStreamEventLine(line: string): StreamEvent | null {
  const trimmed = line.trim()
  if (!trimmed || trimmed.startsWith(':')) return null
  const withoutPrefix = trimmed.startsWith('data:')
    ? trimmed.slice(5).trim()
    : trimmed
  if (withoutPrefix === '[DONE]' || withoutPrefix === '') return null
  try {
    const parsed = JSON.parse(withoutPrefix)
    return parseStreamEvent(parsed)
  } catch {
    return null
  }
}

export function toTaggedStream({
  generationId,
  modelId,
  stream,
}: {
  generationId: string
  modelId: string
  stream: ReadableStream<string>
}): ReadableStream<StreamEvent> {
  return new ReadableStream<StreamEvent>({
    async start(controller) {
      controller.enqueue({
        generationId,
        modelId,
        type: 'generation-start',
        timestamp: Date.now(),
      })
      const reader = stream.getReader()
      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          controller.enqueue({
            generationId,
            modelId,
            type: 'text-delta',
            text: value,
          })
        }
        controller.enqueue({
          generationId,
          modelId,
          type: 'generation-finish',
          finishReason: 'stop',
        })
      } catch (e) {
        controller.enqueue({
          generationId,
          modelId,
          type: 'generation-error',
          error: (e as Error).message,
          code: 'ERR-001',
        })
      } finally {
        controller.close()
      }
    },
  })
}
