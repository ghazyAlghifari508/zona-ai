import { describe, expect, it } from 'vitest'
import { settleGeneration } from '../../src/lib/ai/generation-settlement'

describe('settleGeneration', () => {
  it('completes a run the provider finished normally with text', () => {
    expect(
      settleGeneration({ finalText: 'final answer', finishReason: 'stop' }),
    ).toBe('completed')
  })

  it('fails a run the provider ended with an error, even when text was streamed', () => {
    expect(
      settleGeneration({ finalText: 'partial answer', finishReason: 'error' }),
    ).toBe('failed')
  })

  it('fails a run whose final text is empty or whitespace only', () => {
    expect(settleGeneration({ finalText: '', finishReason: 'stop' })).toBe(
      'failed',
    )
    expect(settleGeneration({ finalText: ' \n\t', finishReason: 'stop' })).toBe(
      'failed',
    )
  })

  it('fails a run the SDK never reported a finish for', () => {
    expect(settleGeneration(null)).toBe('failed')
  })
})
