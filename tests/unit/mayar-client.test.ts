/**
 * @vitest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { env } from '../../src/lib/env.server'
import {
  createMayarCheckout,
  getMayarPaymentRequest,
  getMayarTransaction,
} from '../../src/lib/mayar/client'
import { getMayarBaseUrl } from '../../src/lib/mayar/config'
import {
  mapMayarPaymentRequestStatus,
  mapMayarTransactionStatus,
} from '../../src/lib/mayar/status'
import { ZonaApiError } from '../../src/lib/utils/errors'

type FetchHandler = (
  url: string,
  init: RequestInit,
) => Response | Promise<Response>

const checkoutPayload = {
  statusCode: 200,
  messages: 'success',
  data: {
    id: 'pr-1',
    transactionId: 'tx-1',
    link: 'https://store.myr.id/pl/abc',
    redirectUrl: 'https://app.example.test/payment/zona-pro-1',
  },
}

const transactionPayload = {
  statusCode: 200,
  messages: 'success',
  data: {
    id: 'tx-1',
    amount: 49000,
    status: 'paid',
    paymentMethod: 'QRIS',
    extraData: { orderId: 'zona-pro-1' },
    updatedAt: 1768375112056,
  },
}

const paymentRequestPayload = {
  statusCode: 200,
  messages: 'success',
  data: {
    id: 'pr-1',
    status: 'paid',
    amount: 49000,
    linkUrl: 'https://store.myr.id/pl/abc',
  },
}

function fetchMock(handler: FetchHandler) {
  return vi.fn<typeof fetch>(async (input, init) =>
    handler(String(input), init ?? {}),
  )
}

async function expectErr020(promise: Promise<unknown>): Promise<void> {
  try {
    await promise
    throw new Error('Expected Mayar request to reject')
  } catch (error) {
    expect(error).toBeInstanceOf(ZonaApiError)
    if (!(error instanceof ZonaApiError)) throw error
    expect(error.code).toBe('ERR-020')
  }
}

const checkoutInput = {
  amountIdr: 49000,
  customerName: 'Budi Santoso',
  customerEmail: 'budi@example.test',
  description: 'ZonaLLM Pro · paket standar',
  redirectUrl: 'https://app.example.test/payment/zona-pro-1',
  expiredAt: new Date('2026-12-21T18:00:00.000Z'),
  extraData: {
    orderId: 'zona-pro-1',
    userId: 'user-1',
    planId: 'pro',
    billingPeriod: 'monthly',
  },
}

let previousKey: string | undefined

beforeEach(() => {
  previousKey = env.MAYAR_API_KEY
  env.MAYAR_API_KEY = 'mayar-test-key'
})

afterEach(() => {
  env.MAYAR_API_KEY = previousKey
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Mayar base URL', () => {
  it('uses the documented sandbox and production hosts', () => {
    expect(getMayarBaseUrl('sandbox')).toBe('https://api.mayar.io/hl/v2')
    expect(getMayarBaseUrl('production')).toBe('https://api.mayar.id/hl/v2')
  })

  it('honors an explicit override without a trailing slash', () => {
    expect(
      getMayarBaseUrl('sandbox', 'https://proxy.example.test/hl/v2/'),
    ).toBe('https://proxy.example.test/hl/v2')
  })
})

describe('createMayarCheckout', () => {
  it('posts the documented payment request with Bearer auth', async () => {
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout')
    const fetchFn = fetchMock((url, init) => {
      expect(url).toBe(`${getMayarBaseUrl('sandbox')}/payments/create`)
      expect(init.method).toBe('POST')
      expect(new Headers(init.headers).get('Authorization')).toBe(
        'Bearer mayar-test-key',
      )
      expect(new Headers(init.headers).get('Content-Type')).toBe(
        'application/json',
      )
      expect(JSON.parse(String(init.body))).toEqual({
        name: 'Budi Santoso',
        amount: 49000,
        email: 'budi@example.test',
        description: 'ZonaLLM Pro · paket standar',
        redirectUrl: 'https://app.example.test/payment/zona-pro-1',
        expiredAt: '2026-12-21T18:00:00.000Z',
        extraData: checkoutInput.extraData,
      })
      return new Response(JSON.stringify(checkoutPayload), { status: 200 })
    })
    vi.stubGlobal('fetch', fetchFn)

    const result = await createMayarCheckout(checkoutInput)

    expect(result).toEqual({
      id: 'pr-1',
      transactionId: 'tx-1',
      link: 'https://store.myr.id/pl/abc',
    })
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(timeoutSpy).toHaveBeenCalledOnce()
    expect(timeoutSpy).toHaveBeenCalledWith(15_000)
  })

  it('does not retry checkout creation after a network error', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError('fetch failed'))
    vi.stubGlobal('fetch', fetchFn)

    await expectErr020(createMayarCheckout(checkoutInput))

    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('does not retry a received 4xx response', async () => {
    const fetchFn = fetchMock(
      () =>
        new Response(
          JSON.stringify({ statusCode: 401, messages: 'Unauthorized' }),
          { status: 401 },
        ),
    )
    vi.stubGlobal('fetch', fetchFn)

    await expectErr020(createMayarCheckout(checkoutInput))

    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['invalid JSON', new Response('{', { status: 200 })],
    [
      'a missing link',
      new Response(
        JSON.stringify({ ...checkoutPayload, data: { id: 'pr-1' } }),
        { status: 200 },
      ),
    ],
    [
      'a non-200 envelope',
      new Response(JSON.stringify({ ...checkoutPayload, statusCode: 500 }), {
        status: 200,
      }),
    ],
  ])('maps %s to ERR-020', async (_case, response) => {
    const fetchFn = fetchMock(() => response)
    vi.stubGlobal('fetch', fetchFn)

    await expectErr020(createMayarCheckout(checkoutInput))
  })

  it('rejects when no API key is configured', async () => {
    env.MAYAR_API_KEY = undefined
    const fetchFn = fetchMock(
      () => new Response(JSON.stringify(checkoutPayload)),
    )
    vi.stubGlobal('fetch', fetchFn)

    await expectErr020(createMayarCheckout(checkoutInput))
    expect(fetchFn).not.toHaveBeenCalled()
  })
})

describe('getMayarTransaction', () => {
  it('gets and parses the transaction by encoded id', async () => {
    const fetchFn = fetchMock((url, init) => {
      expect(url).toBe(
        `${getMayarBaseUrl('sandbox')}/transactions/${encodeURIComponent('tx/1')}`,
      )
      expect(init.method).toBe('GET')
      expect(new Headers(init.headers).get('Authorization')).toBe(
        'Bearer mayar-test-key',
      )
      return new Response(
        JSON.stringify({
          ...transactionPayload,
          data: { ...transactionPayload.data, id: 'tx/1' },
        }),
        { status: 200 },
      )
    })
    vi.stubGlobal('fetch', fetchFn)

    const parsed = await getMayarTransaction('tx/1')

    expect(parsed).toMatchObject({
      id: 'tx/1',
      amount: 49000,
      status: 'paid',
      paymentMethod: 'QRIS',
      extraData: { orderId: 'zona-pro-1' },
    })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('retries once after a received 5xx response', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify(transactionPayload), { status: 200 }),
      )
    vi.stubGlobal('fetch', fetchFn)

    const parsed = await getMayarTransaction('tx-1')

    expect(parsed.status).toBe('paid')
    expect(fetchFn).toHaveBeenCalledTimes(2)
  })

  it('does not retry a received 4xx response', async () => {
    const fetchFn = fetchMock(
      () => new Response(JSON.stringify({ statusCode: 404 }), { status: 404 }),
    )
    vi.stubGlobal('fetch', fetchFn)

    await expectErr020(getMayarTransaction('tx-1'))

    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('exposes Retry-After on a 429 without retrying', async () => {
    const fetchFn = fetchMock(
      () =>
        new Response(JSON.stringify({ statusCode: 429 }), {
          status: 429,
          headers: { 'Retry-After': '30' },
        }),
    )
    vi.stubGlobal('fetch', fetchFn)

    const failure = await getMayarTransaction('tx-1').then(
      () => null,
      (error: unknown) => error,
    )

    expect(failure).toBeInstanceOf(ZonaApiError)
    expect(failure).toMatchObject({ code: 'ERR-020', retryAfterSeconds: 30 })
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['invalid JSON', new Response('{', { status: 200 })],
    [
      'a missing status',
      new Response(
        JSON.stringify({
          ...transactionPayload,
          data: { id: 'tx-1', amount: 49000 },
        }),
        { status: 200 },
      ),
    ],
  ])('maps %s to ERR-020', async (_case, response) => {
    const fetchFn = fetchMock(() => response)
    vi.stubGlobal('fetch', fetchFn)

    await expectErr020(getMayarTransaction('tx-1'))
  })
})

describe('getMayarPaymentRequest', () => {
  it('gets and parses the payment request status', async () => {
    const fetchFn = fetchMock((url) => {
      expect(url).toBe(
        `${getMayarBaseUrl('sandbox')}/payments/${encodeURIComponent('pr-1')}`,
      )
      return new Response(JSON.stringify(paymentRequestPayload), {
        status: 200,
      })
    })
    vi.stubGlobal('fetch', fetchFn)

    const parsed = await getMayarPaymentRequest('pr-1')

    expect(parsed).toMatchObject({ id: 'pr-1', status: 'paid', amount: 49000 })
  })
})

describe('Mayar status mapping', () => {
  it.each([
    ['paid', 'paid'],
    ['unpaid', 'pending'],
    ['created', 'pending'],
    ['expired', 'expired'],
    ['PAID', 'paid'],
    ['refunded', null],
  ])('maps transaction status %s to %s', (raw, expected) => {
    expect(mapMayarTransactionStatus(raw)).toBe(expected)
  })

  it.each([
    ['paid', 'paid'],
    ['unpaid', 'pending'],
    ['closed', 'cancelled'],
    ['unknown', null],
  ])('maps payment request status %s to %s', (raw, expected) => {
    expect(mapMayarPaymentRequestStatus(raw)).toBe(expected)
  })
})
