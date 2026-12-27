import { describe, expect, it } from 'vitest'
import {
  planCompareFailure,
  planCompareTerminal,
} from '../../src/lib/ai/compare-terminal'
import {
  createMultiplexStream,
  type StreamEvent,
} from '../../src/lib/ai/multiplex'

describe('compare terminal planning', () => {
  it('emits generation-finish only for a completed settlement', () => {
    expect(
      planCompareTerminal({
        settlement: 'completed',
        timedOut: false,
        finishReason: 'stop',
      }),
    ).toEqual({ type: 'generation-finish', finishReason: 'stop' })
  })

  it('emits generation-error when the stream ends with no content', () => {
    expect(
      planCompareTerminal({
        settlement: 'failed',
        timedOut: false,
        finishReason: 'stop',
      }),
    ).toMatchObject({ type: 'generation-error', code: 'ERR-001' })
  })

  it('emits a timeout error when the watchdog fired', () => {
    expect(
      planCompareTerminal({
        settlement: 'failed',
        timedOut: true,
        finishReason: 'stop',
      }),
    ).toMatchObject({ type: 'generation-error', code: 'ERR-004' })
  })

  it('plans a per-column failure with the timeout code', () => {
    expect(
      planCompareFailure({ timedOut: true, finishReason: 'stop' }),
    ).toEqual({
      message: 'Model tidak merespons dalam batas waktu. Coba lagi.',
      code: 'ERR-004',
    })
    expect(
      planCompareFailure({
        timedOut: false,
        finishReason: 'stop',
        errorMessage: 'Model gagal merespons.',
      }),
    ).toEqual({ message: 'Model gagal merespons.', code: 'ERR-001' })
  })
})

describe('compare multiplex isolation', () => {
  function eventsFor(genId: string, events: Array<Partial<StreamEvent>>) {
    const stream = new ReadableStream<StreamEvent>({
      start(controller) {
        for (const event of events) {
          controller.enqueue({
            generationId: genId,
            modelId: genId,
            ...event,
          } as StreamEvent)
        }
        controller.close()
      },
    })
    return stream
  }

  it('a column that only starts and closes does not suppress the other column', async () => {
    const stalled = eventsFor('stalled-model', [
      { type: 'generation-start', timestamp: 0 },
      {
        type: 'generation-error',
        error: 'Model gagal merespons.',
        code: 'ERR-001',
      },
    ])
    const healthy = eventsFor('healthy-model', [
      { type: 'generation-start', timestamp: 0 },
      { type: 'text-delta', text: 'halo' },
      { type: 'generation-finish', finishReason: 'stop' },
    ])
    const reader = createMultiplexStream([stalled, healthy]).getReader()
    const seen: string[] = []
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      seen.push(`${value.generationId}:${value.type}`)
    }
    expect(seen).toContain('stalled-model:generation-error')
    expect(seen).toContain('healthy-model:text-delta')
    expect(seen).toContain('healthy-model:generation-finish')
  })
})
