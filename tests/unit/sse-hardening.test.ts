import { describe, expect, it } from 'vitest'
import { hardenSseBody, hardenTextBody } from '../../src/lib/ai/sse-hardening'
import { createGenerativeUiSseStream } from '../../src/lib/generative-ui/sse'

const encoder = new TextEncoder()

async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
  const reader = stream.getReader()
  const decoder = new TextDecoder()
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
    .filter((frame) => frame.trim().length > 0)
    .map((frame) => JSON.parse(frame.replace(/^data: /, '')) as unknown)
}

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
})

describe('hardenTextBody', () => {
  it('closes normally when the upstream fails mid-stream', async () => {
    const upstream = failingUpstream(['hello '], 1)
    const output = await readAll(hardenTextBody(upstream))
    expect(output).toBe('hello ')
  })
})
