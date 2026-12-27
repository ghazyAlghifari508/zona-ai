// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { Capacity, runCapacityStream } from '../../src/lib/security/concurrency'
import { boundedRequestBody } from '../../src/lib/security/request-body'
import { isTrustedApiRequest, securityHeaders } from '../../src/lib/security/response'

describe('production resource limits', () => {
  it('reserves weighted slots and releases exactly once', () => {
    const capacity = new Capacity(4)
    const release = capacity.acquire(3)
    expect(capacity.acquire(2)).toBeUndefined()
    const last = capacity.acquire()
    expect(last).toBeTypeOf('function')
    release?.()
    release?.()
    expect(capacity.acquire(4)).toBeUndefined()
    last?.()
    expect(capacity.acquire(4)).toBeTypeOf('function')
  })

  it('releases after completion, setup failure, client cancellation and timeout', async () => {
    const request = new AbortController()
    const release = vi.fn()
    const completed = await runCapacityStream(release, request.signal, 1000, async () => new Response('complete'))
    await completed.text()
    expect(release).toHaveBeenCalledTimes(1)
    await expect(runCapacityStream(release, request.signal, 1000, async () => { throw new Error('setup') })).rejects.toThrow('setup')
    expect(release).toHaveBeenCalledTimes(2)
    const cancel = vi.fn()
    const pending = () => new Response(new ReadableStream({ cancel }))
    const cancelled = await runCapacityStream(release, request.signal, 1000, async () => pending())
    await cancelled.body?.cancel()
    expect(cancel).toHaveBeenCalledTimes(1)
    const timeout = await runCapacityStream(release, request.signal, 10, async () => pending())
    await timeout.text()
    expect(cancel).toHaveBeenCalledTimes(2)
  })

  it('disables the hard body deadline when timeoutMs is 0 and still releases on completion', async () => {
    vi.useFakeTimers()
    try {
      const request = new AbortController()
      const release = vi.fn()
      let streamController!: ReadableStreamDefaultController<Uint8Array>
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          streamController = controller
        },
      })
      const response = await runCapacityStream(
        release,
        request.signal,
        0,
        async () => new Response(stream),
      )
      const reader = response.body?.getReader()
      expect(reader).toBeDefined()
      if (!reader) return
      const pending = reader.read()
      await vi.advanceTimersByTimeAsync(10_000)
      expect(release).not.toHaveBeenCalled()
      streamController.enqueue(new TextEncoder().encode('alive'))
      streamController.close()
      const first = await pending
      expect(new TextDecoder().decode(first.value)).toBe('alive')
      expect((await reader.read()).done).toBe(true)
      expect(release).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('releases capacity when the generation stream ends even if the body is never read', async () => {
    const capacity = new Capacity(2)
    for (let attempt = 0; attempt < 4; attempt++) {
      const slot = capacity.acquire()
      expect(slot).toBeTypeOf('function')
      const release = vi.fn(() => slot?.())
      const response = await runCapacityStream(
        release,
        new AbortController().signal,
        1000,
        async () =>
          new Response(
            new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(new Uint8Array([1]))
                controller.enqueue(new Uint8Array([2]))
                controller.enqueue(new Uint8Array([3]))
                controller.close()
              },
            }),
          ),
      )
      expect(response.body).not.toBeNull()
      await vi.waitFor(() => {
        expect(release).toHaveBeenCalledTimes(1)
      })
      slot?.()
    }
    const next = capacity.acquire(2)
    expect(next).toBeTypeOf('function')
    next?.()
  })

  it('releases exactly once when the consumer cancels before draining', async () => {
    const release = vi.fn()
    const innerCancel = vi.fn()
    const inner = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1]))
        controller.enqueue(new Uint8Array([2]))
        controller.enqueue(new Uint8Array([3]))
      },
      cancel: innerCancel,
    })
    const response = await runCapacityStream(
      release,
      new AbortController().signal,
      1000,
      async () => new Response(inner),
    )
    await response.body?.cancel('client gone')
    await vi.waitFor(() => {
      expect(innerCancel).toHaveBeenCalledTimes(1)
    })
    expect(release).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('releases exactly once on timeout even when the body is never read', async () => {
    const release = vi.fn()
    const innerCancel = vi.fn()
    const inner = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1]))
        controller.enqueue(new Uint8Array([2]))
        controller.enqueue(new Uint8Array([3]))
      },
      cancel: innerCancel,
    })
    const response = await runCapacityStream(
      release,
      new AbortController().signal,
      10,
      async () => new Response(inner),
    )
    expect(response.body).not.toBeNull()
    await vi.waitFor(() => {
      expect(release).toHaveBeenCalledTimes(1)
    })
    expect(innerCancel).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('releases exactly once when a multi-chunk stream drains normally', async () => {
    const release = vi.fn()
    const encoder = new TextEncoder()
    const response = await runCapacityStream(
      release,
      new AbortController().signal,
      1000,
      async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(encoder.encode('a'))
              controller.enqueue(encoder.encode('b'))
              controller.enqueue(encoder.encode('c'))
              controller.close()
            },
          }),
        ),
    )
    expect(await response.text()).toBe('abc')
    expect(release).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('releases once and propagates an upstream stream error', async () => {
    const release = vi.fn()
    const response = await runCapacityStream(
      release,
      new AbortController().signal,
      1000,
      async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new Uint8Array([1]))
              controller.error(new Error('upstream failed'))
            },
          }),
        ),
    )
    await expect(response.text()).rejects.toThrow('upstream failed')
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('rejects oversized streamed bodies before parsing', async () => {
    const body = new ReadableStream<Uint8Array>({ start(controller) {
      controller.enqueue(new Uint8Array(12))
      controller.close()
    } })
    const request = new Request('https://app.example.test/upload', { method: 'POST', body, duplex: 'half' } as RequestInit)
    await expect(boundedRequestBody(request, 10).arrayBuffer()).rejects.toMatchObject({ status: 413 })
  })
})

describe('production HTTP policy', () => {
  it('enforces protections and allows the configured Snap origin only when needed', () => {
    const off = securityHeaders('nonce-fixture')
    expect(off.get('strict-transport-security')).toBe('max-age=31536000')
    expect(off.get('x-content-type-options')).toBe('nosniff')
    expect(off.get('content-security-policy')).toContain("frame-src 'none'")
    const on = securityHeaders('nonce-fixture', 'https://app.sandbox.midtrans.com')
    expect(on.get('content-security-policy')).toContain('frame-src https://app.sandbox.midtrans.com')
    expect(on.get('content-security-policy')).not.toContain('https://app.midtrans.com')
  })

  it('rejects cross-origin mutations but delegates the webhook to Midtrans verification', () => {
    const origin = 'https://app.example.test'
    const post = (path: string, source: string) => new Request(`${origin}${path}`, { method: 'POST', headers: { origin: source } })
    expect(isTrustedApiRequest(post('/api/files/upload', 'https://elsewhere.example.test'), origin)).toBe(false)
    expect(isTrustedApiRequest(post('/api/files/upload', origin), origin)).toBe(true)
    expect(isTrustedApiRequest(post('/api/payments/midtrans/webhook', 'https://midtrans.example.test'), origin)).toBe(true)
  })
})
