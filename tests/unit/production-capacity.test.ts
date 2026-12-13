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
