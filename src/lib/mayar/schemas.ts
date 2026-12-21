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
 * Documented webhook envelope. The exact `data` fields vary per event and the
 * official table documents `data.id` as the webhook id (the history examples
 * show a transaction id), so `data` stays untrusted and tolerant: it is only
 * used to locate a stored payment, never to grant anything.
 */
export const mayarWebhookSchema = z.object({
  event: z.string().min(1).max(64),
  data: z.record(z.string(), z.unknown()),
})

export type MayarWebhookPayload = z.infer<typeof mayarWebhookSchema>
