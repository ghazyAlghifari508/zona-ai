import { afterEach, describe, expect, it, vi } from 'vitest'
import { createArtifactSseParser } from '../../src/lib/ai/artifact-stream'
import { parseStreamEventLine } from '../../src/lib/ai/multiplex'
import {
  hardenSseBody,
  hardenTextBody,
  parseSseDataLine,
} from '../../src/lib/ai/sse-hardening'
import { createGenerativeUiSseStream } from '../../src/lib/generative-ui/sse'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader()
  let out = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    out += decoder.decode(value, { stream: true })
  }
  return out
}

function failingUpstream(parts: string[], failAfter: number) {
  let index = 0
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index >= failAfter) {
        controller.error(new Error('provider stream aborted'))
        return
      }
      const part = parts[index]
      index += 1
      if (part === undefined) {
        controller.close()
        return
      }
      controller.enqueue(encoder.encode(part))
    },
  })
}

function frames(output: string): unknown[] {
  return output
    .split('\n\n')
    .map((frame) => frame.trim())
    .filter((frame) => frame.startsWith('data:'))
    .map((frame) => JSON.parse(frame.replace(/^data: /, '')) as unknown)
}

afterEach(() => {
  vi.useRealTimers()
})

describe('createGenerativeUiSseStream mid-stream failure', () => {
  it('emits the text delta, then a terminal error event, and closes cleanly', async () => {
    async function* stream() {
      yield { type: 'text-delta', text: 'Sebelum.' }
      throw new Error('provider aborted mid-response')
    }
    const output = await readAll(createGenerativeUiSseStream(stream()))
    expect(frames(output)).toEqual([
      { type: 'text-delta', delta: 'Sebelum.' },
      {
        type: 'generation-error',
        error: 'Model gagal merespons.',
        code: 'ERR-001',
      },
    ])
  })

  it('emits a terminal error event when the stream throws before any event', async () => {
    function failingIterable(): AsyncIterable<unknown> {
      return {
        [Symbol.asyncIterator]() {
          return {
            next() {
              return Promise.reject(
                new Error('provider failed before first token'),
              )
            },
          }
        },
      }
    }
    const output = await readAll(createGenerativeUiSseStream(failingIterable()))
    expect(frames(output)).toEqual([
      {
        type: 'generation-error',
        error: 'Model gagal merespons.',
        code: 'ERR-001',
      },
    ])
  })

  it('flushes an open comment immediately and pings while the model is pending', async () => {
    vi.useFakeTimers()
    const { promise: gate, resolve: release } = Promise.withResolvers<void>()
    async function* stream() {
      await gate
      yield { type: 'text-delta', text: 'Halo' }
      yield { type: 'finish', finishReason: 'stop' }
    }
    const reader = createGenerativeUiSseStream(stream(), {
      heartbeatMs: 1_000,
    }).getReader()

    expect(decoder.decode((await reader.read()).value)).toBe(': open\n\n')

    const pendingPing = reader.read()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(decoder.decode((await pendingPing).value)).toBe(': ping\n\n')

    release()
    expect(decoder.decode((await reader.read()).value)).toBe(
      'data: {"type":"text-delta","delta":"Halo"}\n\n',
    )
    expect(frames(decoder.decode((await reader.read()).value))).toEqual([
      { type: 'generation-finish', finishReason: 'stop' },
    ])
    expect((await reader.read()).done).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('stops pinging after the client cancels the stream', async () => {
    vi.useFakeTimers()
    async function* stream() {
      await Promise.withResolvers<never>().promise
      yield { type: 'text-delta', text: 'never' }
    }
    const reader = createGenerativeUiSseStream(stream(), {
      heartbeatMs: 1_000,
    }).getReader()
    await reader.read()
    await reader.cancel()
    expect(vi.getTimerCount()).toBe(0)
    expect(() => vi.advanceTimersByTime(10_000)).not.toThrow()
  })
})

describe('hardened native-tools SSE terminal contract', () => {
  function nativeResponse(fullStream: AsyncIterable<unknown>) {
    return hardenSseBody({
      upstream: createGenerativeUiSseStream(fullStream, { heartbeatMs: 0 }),
      terminalEvent: {
        type: 'generation-error',
        error: 'Model gagal merespons.',
        code: 'ERR-001',
      },
      heartbeatMs: 0,
    })
  }

  it('forwards one successful terminal event after all SDK steps', async () => {
    async function* stream() {
      yield { type: 'start' }
      yield { type: 'start-step' }
      yield { type: 'text-delta', text: 'A' }
      yield { type: 'finish-step', finishReason: 'tool-calls' }
      yield { type: 'start-step' }
      yield { type: 'text-delta', text: 'B' }
      yield { type: 'finish-step', finishReason: 'stop' }
      yield { type: 'finish', finishReason: 'stop' }
    }

    expect(frames(await readAll(nativeResponse(stream())))).toEqual([
      { type: 'text-delta', delta: 'A' },
      { type: 'text-delta', delta: 'B' },
      { type: 'generation-finish', finishReason: 'stop' },
    ])
  })

  it.each([
    {
      name: 'an SDK error finish',
      tail: [{ type: 'finish', finishReason: 'error' }],
    },
    {
      name: 'an SDK error followed by a normal finish',
      tail: [
        { type: 'error', error: new Error('provider failure') },
        { type: 'finish', finishReason: 'stop' },
      ],
    },
    {
      name: 'an SDK abort',
      tail: [{ type: 'abort' }],
    },
    {
      name: 'EOF before the overall finish',
      tail: [{ type: 'finish-step', finishReason: 'stop' }],
    },
  ])('still emits one error after $name', async ({ tail }) => {
    async function* stream() {
      yield { type: 'text-delta', text: 'A' }
      yield* tail
    }

    expect(frames(await readAll(nativeResponse(stream())))).toEqual([
      { type: 'text-delta', delta: 'A' },
      expect.objectContaining({ type: 'generation-error', code: 'ERR-001' }),
    ])
  })

  it('does not report success if the final SDK callback throws', async () => {
    async function* stream() {
      yield { type: 'text-delta', text: 'A' }
      yield { type: 'finish', finishReason: 'stop' }
      throw new Error('finalization failed')
    }

    expect(frames(await readAll(nativeResponse(stream())))).toEqual([
      { type: 'text-delta', delta: 'A' },
      expect.objectContaining({ type: 'generation-error', code: 'ERR-001' }),
    ])
  })

  it('keeps a completed stream without renderable content an error', async () => {
    async function* stream() {
      yield { type: 'finish', finishReason: 'stop' }
    }

    expect(frames(await readAll(nativeResponse(stream())))).toEqual([
      expect.objectContaining({ type: 'generation-error', code: 'ERR-001' }),
    ])
  })
})

describe('hardenSseBody', () => {
  const terminal = {
    type: 'generation-error',
    error: 'Model gagal merespons.',
    code: 'ERR-001',
  }

  it('forwards chunks, appends one terminal frame on error, and closes cleanly', async () => {
    const upstream = failingUpstream(
      ['data: {"type":"text-delta","delta":"Halo"}\n\n'],
      1,
    )
    const output = await readAll(
      hardenSseBody({ upstream, terminalEvent: terminal }),
    )
    const parsed = frames(output)
    expect(parsed[0]).toEqual({ type: 'text-delta', delta: 'Halo' })
    expect(parsed.at(-1)).toEqual(terminal)
  })

  it('keeps a successful terminal frame when the upstream closes normally', async () => {
    const finish = { type: 'generation-finish', finishReason: 'stop' }
    const upstream = failingUpstream([`data: ${JSON.stringify(finish)}\n\n`], 2)
    const output = await readAll(
      hardenSseBody({ upstream, terminalEvent: terminal }),
    )
    expect(frames(output)).toEqual([finish])
  })

  it('does not add a duplicate terminal frame when the upstream already finished', async () => {
    const upstream = failingUpstream(
      [
        'data: {"type":"text-delta","delta":"Halo"}\n\n',
        'data: {"type":"generation-finish","finishReason":"stop"}\n\n',
      ],
      2,
    )
    const output = await readAll(
      hardenSseBody({ upstream, terminalEvent: terminal }),
    )
    const parsed = frames(output)
    expect(parsed).toHaveLength(2)
    expect(parsed.at(-1)).toMatchObject({ type: 'generation-finish' })
  })

  it('never throws out of the stream when the upstream errors before any chunk', async () => {
    const upstream = failingUpstream([], 0)
    const output = await readAll(
      hardenSseBody({ upstream, terminalEvent: terminal }),
    )
    expect(frames(output)).toEqual([terminal])
  })

  it('starts the terminal frame on a new boundary when upstream fails mid-frame', async () => {
    const upstream = failingUpstream(
      ['data: {"type":"text-delta","delta":"Hal'],
      1,
    )
    const output = await readAll(
      hardenSseBody({ upstream, terminalEvent: terminal }),
    )
    const lastFrame = output.trimEnd().split('\n\n').at(-1) ?? ''
    expect(JSON.parse(lastFrame.replace(/^data: /, '')) as unknown).toEqual(
      terminal,
    )
  })

  it('feeds the first chunk as an open comment and pings before upstream produces', async () => {
    vi.useFakeTimers()
    const upstream = new ReadableStream<Uint8Array>({ start() {} })
    const reader = hardenSseBody({
      upstream,
      terminalEvent: terminal,
      heartbeatMs: 1_000,
    }).getReader()

    expect(decoder.decode((await reader.read()).value)).toBe(': open\n\n')

    const pendingPing = reader.read()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(decoder.decode((await pendingPing).value)).toBe(': ping\n\n')

    await reader.cancel()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('clears the heartbeat after the stream closes', async () => {
    vi.useFakeTimers()
    const upstream = failingUpstream(
      ['data: {"type":"text-delta","delta":"Halo"}\n\n'],
      1,
    )
    const output = await readAll(
      hardenSseBody({
        upstream,
        terminalEvent: terminal,
        heartbeatMs: 1_000,
      }),
    )
    expect(output.startsWith(': open\n\n')).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    expect(() => vi.advanceTimersByTime(10_000)).not.toThrow()
  })

  it('defers a ping rather than splitting an incomplete upstream frame', async () => {
    vi.useFakeTimers()
    let upstreamController!: ReadableStreamDefaultController<Uint8Array>
    const upstream = new ReadableStream<Uint8Array>({
      start(controller) {
        upstreamController = controller
      },
    })
    const reader = hardenSseBody({
      upstream,
      terminalEvent: terminal,
      heartbeatMs: 1_000,
    }).getReader()

    expect(decoder.decode((await reader.read()).value)).toBe(': open\n\n')

    upstreamController.enqueue(
      encoder.encode('data: {"type":"text-delta","delta":"'),
    )
    expect(decoder.decode((await reader.read()).value)).toBe(
      'data: {"type":"text-delta","delta":"',
    )

    await vi.advanceTimersByTimeAsync(1_000)
    upstreamController.enqueue(encoder.encode('Halo"}\n\n'))

    expect(decoder.decode((await reader.read()).value)).toBe('Halo"}\n\n')
    expect(decoder.decode((await reader.read()).value)).toBe(': ping\n\n')

    await reader.cancel()
  })
})

describe('idle deadline hardening', () => {
  const terminal = {
    type: 'generation-error',
    error: 'Model gagal merespons.',
    code: 'ERR-001',
  }
  const timeoutEvent = {
    type: 'generation-error',
    error: 'Model tidak merespons dalam batas waktu. Coba lagi.',
    code: 'ERR-004',
  }

  it('emits the timeout event and closes even when the upstream ignores read cancel', async () => {
    vi.useFakeTimers()
    const onIdleTimeout = vi.fn()
    const upstream = new ReadableStream<Uint8Array>({
      start() {},
      cancel() {
        return Promise.withResolvers<void>().promise
      },
    })
    const reader = hardenSseBody({
      upstream,
      terminalEvent: terminal,
      timeoutEvent,
      idleTimeoutMs: 1_000,
      heartbeatMs: 0,
      onIdleTimeout,
    }).getReader()

    expect(decoder.decode((await reader.read()).value)).toBe(': open\n\n')
    const pending = reader.read()
    await vi.advanceTimersByTimeAsync(1_000)
    const timedOut = await pending
    expect(decoder.decode(timedOut.value)).toBe(
      `data: ${JSON.stringify(timeoutEvent)}\n\n`,
    )
    expect(onIdleTimeout).toHaveBeenCalledTimes(1)
    expect((await reader.read()).done).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps heartbeats from masking a stalled upstream', async () => {
    vi.useFakeTimers()
    const onIdleTimeout = vi.fn()
    const upstream = new ReadableStream<Uint8Array>({ start() {} })
    const reader = hardenSseBody({
      upstream,
      terminalEvent: terminal,
      timeoutEvent,
      idleTimeoutMs: 250,
      heartbeatMs: 100,
      onIdleTimeout,
    }).getReader()

    expect(decoder.decode((await reader.read()).value)).toBe(': open\n\n')
    const ping = reader.read()
    await vi.advanceTimersByTimeAsync(100)
    expect(decoder.decode((await ping).value)).toBe(': ping\n\n')
    const nextPing = reader.read()
    await vi.advanceTimersByTimeAsync(100)
    expect(decoder.decode((await nextPing).value)).toBe(': ping\n\n')
    const timeout = reader.read()
    await vi.advanceTimersByTimeAsync(50)
    expect(decoder.decode((await timeout).value)).toBe(
      `data: ${JSON.stringify(timeoutEvent)}\n\n`,
    )
    expect(onIdleTimeout).toHaveBeenCalledTimes(1)
    expect((await reader.read()).done).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("emits default heartbeats before Bun's 10s transport idle timeout", async () => {
    vi.useFakeTimers()
    const upstream = new ReadableStream<Uint8Array>({ start() {} })
    const reader = hardenSseBody({
      upstream,
      terminalEvent: terminal,
      timeoutEvent,
      idleTimeoutMs: 60_000,
      onIdleTimeout: vi.fn(),
    }).getReader()

    expect(decoder.decode((await reader.read()).value)).toBe(': open\n\n')

    let firstPing: string | null = null
    const pendingPing = reader.read().then(({ value }) => {
      firstPing = value ? decoder.decode(value) : null
    })
    await vi.advanceTimersByTimeAsync(9_000)
    const received = firstPing
    await reader.cancel()
    await pendingPing
    expect(received).toBe(': ping\n\n')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('resets the idle deadline on each chunk so a slow but alive stream completes', async () => {
    vi.useFakeTimers()
    const onIdleTimeout = vi.fn()
    let upstreamController!: ReadableStreamDefaultController<Uint8Array>
    const upstream = new ReadableStream<Uint8Array>({
      start(controller) {
        upstreamController = controller
      },
    })
    const reader = hardenSseBody({
      upstream,
      terminalEvent: terminal,
      timeoutEvent,
      idleTimeoutMs: 1_000,
      heartbeatMs: 0,
      onIdleTimeout,
    }).getReader()

    expect(decoder.decode((await reader.read()).value)).toBe(': open\n\n')

    for (let i = 1; i <= 3; i += 1) {
      // Total active time (1800ms) exceeds the 1000ms idle deadline, but each
      // gap between chunks stays below it.
      await vi.advanceTimersByTimeAsync(600)
      const pending = reader.read()
      upstreamController.enqueue(encoder.encode(`data: {"n":${i}}\n\n`))
      const chunk = await pending
      expect(decoder.decode(chunk.value)).toContain(`"n":${i}`)
    }

    const tail = reader.read()
    upstreamController.close()
    expect(decoder.decode((await tail).value)).toBe(
      `data: ${JSON.stringify(terminal)}\n\n`,
    )
    expect((await reader.read()).done).toBe(true)
    expect(onIdleTimeout).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('closes a stalled plain text body at the idle deadline and emits the timeout event', async () => {
    vi.useFakeTimers()
    const onIdleTimeout = vi.fn()
    const upstream = new ReadableStream<Uint8Array>({
      start() {},
      cancel() {
        return Promise.withResolvers<void>().promise
      },
    })
    const reader = hardenTextBody(upstream, {
      idleTimeoutMs: 500,
      timeoutEvent,
      onIdleTimeout,
    }).getReader()

    const pending = reader.read()
    await vi.advanceTimersByTimeAsync(500)
    const timedOut = await pending
    expect(decoder.decode(timedOut.value)).toBe(
      `data: ${JSON.stringify(timeoutEvent)}\n\n`,
    )
    expect((await reader.read()).done).toBe(true)
    expect(onIdleTimeout).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('hardenTextBody', () => {
  it('closes normally when the upstream fails mid-stream', async () => {
    const upstream = failingUpstream(['hello '], 1)
    const output = await readAll(hardenTextBody(upstream))
    expect(output).toBe('hello ')
  })
})

describe('client SSE comment handling', () => {
  it('skips comment lines and still parses subsequent data frames', () => {
    expect(parseSseDataLine(': open')).toBeNull()
    expect(parseSseDataLine(': ping')).toBeNull()
    expect(parseSseDataLine('event: message')).toBeNull()
    expect(parseSseDataLine('data: {"type":"text-delta","delta":"Halo"}')).toBe(
      '{"type":"text-delta","delta":"Halo"}',
    )

    const chunk =
      ': open\n\n: ping\n\ndata: {"type":"text-delta","delta":"Halo"}\n\n'
    const payloads = chunk
      .split('\n')
      .map(parseSseDataLine)
      .filter((payload): payload is string => payload !== null)
    expect(payloads).toEqual(['{"type":"text-delta","delta":"Halo"}'])
  })

  it('ignores comments in the compare stream event line parser', () => {
    expect(parseStreamEventLine(': open')).toBeNull()
    expect(parseStreamEventLine(': ping')).toBeNull()
    expect(
      parseStreamEventLine(
        'data: {"generationId":"g1","modelId":"model-a","type":"text-delta","text":"Halo"}',
      ),
    ).toMatchObject({ type: 'text-delta', text: 'Halo' })
  })

  it('ignores comment frames in the artifact SSE parser', () => {
    const events: unknown[] = []
    const errors: Error[] = []
    const parser = createArtifactSseParser({
      onEvent: (event) => {
        events.push(event)
      },
      onError: (error) => {
        errors.push(error)
      },
    })
    parser.push(': open\n\n')
    parser.push(
      `data: ${JSON.stringify({
        type: 'artifact-status',
        generationId: '10000000-0000-4000-8000-000000000001',
        modelId: 'model-a',
        kind: 'prd',
        operation: 'create',
        phase: 'generating',
      })}\n\n`,
    )
    parser.push(': ping\n\n')
    parser.flush()
    expect(errors).toEqual([])
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      type: 'artifact-status',
      phase: 'generating',
    })
  })
})
