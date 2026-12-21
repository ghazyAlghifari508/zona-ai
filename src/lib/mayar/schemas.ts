import { z } from 'zod'

/** V2 response envelope: `{ statusCode, messages, data }`. */
export const mayarEnvelopeSchema = z.object({
  statusCode: z.number().int(),
  messages: z.string().optional(),
  message: z.string().optional(),
})

export const mayarCheckoutResponseSchema = mayarEnvelopeSchema.extend({
  data: z.object({
    id: z.string().min(1),
    transactionId: z.string().min(1),
    link: z.string().url(),
    redirectUrl: z.string().url().nullish(),
  }),
})

export type MayarCheckout = {
  id: string
  transactionId: string
  link: string
}

export const mayarTransactionSchema = mayarEnvelopeSchema.extend({
  data: z.object({
    id: z.string().min(1),
    amount: z.number(),
    status: z.string().min(1),
    paymentMethod: z.string().nullish(),
    extraData: z.record(z.string(), z.unknown()).nullish(),
    createdAt: z.number().optional(),
    updatedAt: z.number().optional(),
    expirationDate: z.number().optional(),
    invoiceCode: z.string().nullish(),
  }),
})

export type MayarTransaction = z.infer<typeof mayarTransactionSchema>['data']

export const mayarPaymentRequestSchema = mayarEnvelopeSchema.extend({
  data: z.object({
    id: z.string().min(1),
    status: z.string().min(1),
    amount: z.number(),
    linkUrl: z.string().optional(),
  }),
})

export type MayarPaymentRequest = z.infer<
  typeof mayarPaymentRequestSchema
>['data']

/**
 * Documented webhook shape for `payment.received`. Mayar sends no signature,
 * so this payload is only a trigger; benefits are granted after an
 * authenticated API verification.
 */
export const mayarWebhookSchema = z.object({
  event: z.string().min(1).max(64),
  data: z.object({
    id: z.string().max(64).optional(),
    transactionId: z.string().max(64).optional(),
    status: z.string().max(32).optional(),
    transactionStatus: z.string().max(32).optional(),
    amount: z.number().optional(),
    productId: z.string().max(64).optional(),
    productType: z.string().max(64).optional(),
    paymentMethod: z.string().max(64).nullish(),
  }),
})

export type MayarWebhookPayload = z.infer<typeof mayarWebhookSchema>
