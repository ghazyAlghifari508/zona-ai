import type { ResponseActivityWireEvent } from '../chat/response-activity'
import { parseSseDataLine } from './sse-hardening'

type ActivityScope = 'single' | 'compare'

export class StreamActivityTracker {
  private reasoningStartedAt: number | null = null
  private reasoningAccumulatedMs = 0
  private reasoningObserved = false
  private toolActive = false
  private readonly scope: ActivityScope
  private readonly now: () => number

  constructor(options: { scope?: ActivityScope; now?: () => number } = {}) {
    this.scope = options.scope ?? 'single'
    this.now = options.now ?? Date.now
  }

  onReasoningStart(): ResponseActivityWireEvent[] {
    if (this.reasoningStartedAt !== null) return []
    const events: ResponseActivityWireEvent[] = []
    if (this.toolActive) {
      this.toolActive = false
      events.push({
        type: 'tool-status',
        phase: 'completed',
        scope: this.scope,
      })
    }
    this.reasoningStartedAt = this.now()
    this.reasoningObserved = true
    events.push({
      type: 'reasoning-status',
      phase: 'started',
      scope: this.scope,
    })
    return events
  }

  onReasoningDelta(text: string | undefined): ResponseActivityWireEvent[] {
    if (!text) return []
    return this.onReasoningStart()
  }

  onReasoningEnd(): ResponseActivityWireEvent[] {
    if (this.reasoningStartedAt === null) return []
    this.reasoningAccumulatedMs += Math.max(
      0,
      this.now() - this.reasoningStartedAt,
    )
    this.reasoningStartedAt = null
    return [
      {
        type: 'reasoning-status',
        phase: 'completed',
        scope: this.scope,
        durationMs: this.reasoningAccumulatedMs,
      },
    ]
  }

  onToolActivityStart(): ResponseActivityWireEvent[] {
    const events: ResponseActivityWireEvent[] = []
    events.push(...this.onReasoningEnd())
    if (!this.toolActive) {
      this.toolActive = true
      events.push({ type: 'tool-status', phase: 'started', scope: this.scope })
    }
    return events
  }

  onToolActivityEnd(): ResponseActivityWireEvent[] {
    if (!this.toolActive) return []
    this.toolActive = false
    return [{ type: 'tool-status', phase: 'completed', scope: this.scope }]
  }

  onContentStart(): ResponseActivityWireEvent[] {
    return [...this.onReasoningEnd(), ...this.onToolActivityEnd()]
  }

  onTerminal(kind: 'finish' | 'error' | 'abort'): ResponseActivityWireEvent[] {
    if (kind === 'finish') {
      return [...this.onReasoningEnd(), ...this.onToolActivityEnd()]
    }
    this.reasoningStartedAt = null
    this.toolActive = false
    return []
  }

  hasObservedReasoning(): boolean {
    return this.reasoningObserved
  }
}

export function transformSingleSseActivityStream(
  upstream: ReadableStream<Uint8Array>,
): ReadableStream<Uint8Array> {
  const reader = upstream.getReader()
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  const tracker = new StreamActivityTracker({ scope: 'single' })
  let lineBuffer = ''
  let closed = false

  const encodeEvents = (events: ResponseActivityWireEvent[]) =>
    events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('')

  const transformLine = (line: string): string => {
    const payload = parseSseDataLine(line)
    if (payload === null) return `${line}\n`

    let parsed: Record<string, unknown> | null = null
    try {
      const value: unknown = JSON.parse(payload)
      parsed =
        value && typeof value === 'object'
          ? (value as Record<string, unknown>)
          : null
    } catch {
      return `${line}\n`
    }
    if (!parsed || typeof parsed.type !== 'string') return `${line}\n`

    switch (parsed.type) {
      case 'reasoning-start':
        return encodeEvents(tracker.onReasoningStart())
      case 'reasoning-delta': {
        const text =
          typeof parsed.delta === 'string'
            ? parsed.delta
            : typeof parsed.text === 'string'
              ? parsed.text
              : typeof parsed.textDelta === 'string'
                ? parsed.textDelta
                : undefined
        return encodeEvents(tracker.onReasoningDelta(text))
      }
      case 'reasoning-end':
        return encodeEvents(tracker.onReasoningEnd())
      case 'tool-input-start':
      case 'tool-input-available':
      case 'tool-call':
        return `${encodeEvents(tracker.onToolActivityStart())}${line}\n`
      case 'tool-output-available':
      case 'tool-input-error':
      case 'tool-result':
      case 'tool-error':
        return `${encodeEvents(tracker.onToolActivityEnd())}${line}\n`
      case 'text-delta':
        return `${encodeEvents(tracker.onContentStart())}${line}\n`
      case 'finish': {
        const kind = parsed.finishReason === 'error' ? 'error' : 'finish'
        return `${encodeEvents(tracker.onTerminal(kind))}${line}\n`
      }
      case 'error':
      case 'abort':
        return `${encodeEvents(tracker.onTerminal(parsed.type))}${line}\n`
      default:
        return `${line}\n`
    }
  }

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const emitText = (text: string) => {
        if (!text || closed) return
        try {
          controller.enqueue(encoder.encode(text))
        } catch {
          closed = true
        }
      }

      try {
        while (!closed) {
          const { done, value } = await reader.read()
          if (done) break
          lineBuffer += decoder.decode(value, { stream: true })
          const lines = lineBuffer.split('\n')
          lineBuffer = lines.pop() ?? ''
          for (const line of lines) {
            emitText(transformLine(line))
          }
        }
        lineBuffer += decoder.decode()
        if (lineBuffer.length > 0 && !closed) {
          emitText(transformLine(lineBuffer))
        }
      } catch (error) {
        if (!closed) {
          controller.error(error)
          closed = true
          return
        }
      } finally {
        if (!closed) {
          closed = true
          try {
            controller.close()
          } catch {}
        }
        try {
          reader.releaseLock()
        } catch {}
      }
    },
    cancel(reason) {
      closed = true
      return reader.cancel(reason).catch(() => {})
    },
  })
}
