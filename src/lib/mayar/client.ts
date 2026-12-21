import { ZonaApiError } from '../utils/errors'
import { mayarCredentials } from './config'
import {
  type MayarCheckout,
  type MayarPaymentRequest,
  type MayarTransaction,
  mayarCheckoutResponseSchema,
  mayarEnvelopeSchema,
  mayarPaymentRequestSchema,
  mayarTransactionSchema,
} from './schemas'

if (typeof window !== 'undefined') {
  throw new Error('src/lib/mayar/client.ts is server-only')
}

const REQUEST_TIMEOUT_MS = 15_000
const MAX_ATTEMPTS = 2

interface MayarRequestOptions {
  method: 'GET' | 'POST'
  body?: unknown
  /** Retry only idempotent reads; never a checkout creation. */
  retry?: boolean
  signal?: AbortSignal
}

function throwMayarError(
  details: string,
  retryable = true,
  retryAfterSeconds?: number,
): never {
  const error = new ZonaApiError(
    `ERR-020: Payment service is temporarily unavailable. Please try again. (${details})`,
    'ERR-020',
    502,
    retryable,
  )
  if (retryAfterSeconds !== undefined) {
    error.retryAfterSeconds = retryAfterSeconds
  }
  throw error
}

function parseEnvelope(payload: unknown): void {
  const envelope = mayarEnvelopeSchema.safeParse(payload)
  if (!envelope.success) throwMayarError('Malformed Mayar response')
  if (envelope.data.statusCode !== 200) {
    throwMayarError(`Mayar status ${envelope.data.statusCode}`)
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return throwMayarError('Malformed Mayar response')
  }
}

async function mayarRequest(
  path: string,
  options: MayarRequestOptions,
): Promise<unknown> {
  const credentials = mayarCredentials()
  if (!credentials) throwMayarError('Mayar configuration unavailable', false)

  const attempts = options.retry ? MAX_ATTEMPTS : 1
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${credentials.apiKey}`,
  }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json'

  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      const response = await fetch(`${credentials.baseUrl}${path}`, {
        method: options.method,
        headers,
        ...(options.body === undefined
          ? {}
          : { body: JSON.stringify(options.body) }),
        redirect: 'error',
        signal: options.signal
          ? AbortSignal.any([options.signal, timeout])
          : timeout,
      })

      if (options.retry && response.status >= 500 && attempt < attempts - 1) {
        continue
      }
      if (!response.ok) {
        const retryAfter = Number(response.headers.get('retry-after'))
        throwMayarError(
          `Mayar returned ${response.status}`,
          response.status >= 500 || response.status === 429,
          response.status === 429 &&
            Number.isFinite(retryAfter) &&
            retryAfter > 0
            ? retryAfter
            : undefined,
        )
      }
      return await readJson(response)
    } catch (error) {
      if (error instanceof ZonaApiError) throw error
      if (options.signal?.aborted || attempt === attempts - 1) {
        throwMayarError('Mayar request failed')
      }
    }
  }

  return throwMayarError('Mayar request failed')
}

export interface CreateMayarCheckoutInput {
  amountIdr: number
  customerName: string
  customerEmail: string
  description: string
  redirectUrl: string
  expiredAt: Date
  extraData: Record<string, string>
}

/**
 * Creates a hosted Mayar payment request (`POST /hl/v2/payments/create`).
 * The customer's mobile number is optional on this endpoint and ZonaLLM does
 * not collect one. The request is never retried: a repeat could create a
 * second payable link after an ambiguous network failure.
 */
export async function createMayarCheckout(
  input: CreateMayarCheckoutInput,
): Promise<MayarCheckout> {
  const payload = await mayarRequest('/payments/create', {
    method: 'POST',
    body: {
      name: input.customerName,
      amount: input.amountIdr,
      email: input.customerEmail,
      description: input.description,
      redirectUrl: input.redirectUrl,
      expiredAt: input.expiredAt.toISOString(),
      extraData: input.extraData,
    },
  })
  parseEnvelope(payload)
  const parsed = mayarCheckoutResponseSchema.safeParse(payload)
  if (!parsed.success) throwMayarError('Malformed Mayar checkout response')
  return {
    id: parsed.data.data.id,
    transactionId: parsed.data.data.transactionId,
    link: parsed.data.data.link,
  }
}

/** Reads one transaction (`GET /hl/v2/transactions/{id}`) for verification. */
export async function getMayarTransaction(
  transactionId: string,
  signal?: AbortSignal,
): Promise<MayarTransaction> {
  const payload = await mayarRequest(
    `/transactions/${encodeURIComponent(transactionId)}`,
    { method: 'GET', retry: true, signal },
  )
  parseEnvelope(payload)
  const parsed = mayarTransactionSchema.safeParse(payload)
  if (!parsed.success) throwMayarError('Malformed Mayar transaction response')
  return parsed.data.data
}

/** Reads one payment request (`GET /hl/v2/payments/{id}`) for verification. */
export async function getMayarPaymentRequest(
  paymentRequestId: string,
  signal?: AbortSignal,
): Promise<MayarPaymentRequest> {
  const payload = await mayarRequest(
    `/payments/${encodeURIComponent(paymentRequestId)}`,
    { method: 'GET', retry: true, signal },
  )
  parseEnvelope(payload)
  const parsed = mayarPaymentRequestSchema.safeParse(payload)
  if (!parsed.success)
    throwMayarError('Malformed Mayar payment request response')
  return parsed.data.data
}
