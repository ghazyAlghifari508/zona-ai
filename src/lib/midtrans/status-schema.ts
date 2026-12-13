import { z } from 'zod'

export const midtransStatusSchema = z.object({
  order_id: z.string().min(1),
  status_code: z.string().min(1),
  gross_amount: z.string().min(1),
  transaction_status: z.string().min(1),
  signature_key: z.string().min(1),
  transaction_id: z.string().optional(),
  payment_type: z.string().optional(),
  fraud_status: z.string().optional(),
  settlement_time: z.string().optional(),
  status_message: z.string().optional(),
  currency: z.string().optional(),
})

export type MidtransStatus = z.infer<typeof midtransStatusSchema>

export const midtransNotificationSchema = z.object({
  order_id: z
    .string()
    .min(1)
    .max(50)
    .regex(/^[a-zA-Z0-9._~-]+$/),
  status_code: z.string().regex(/^\d{3}$/),
  gross_amount: z
    .string()
    .max(20)
    .regex(/^\d+(?:\.\d{1,2})?$/),
  signature_key: z.string().regex(/^[\da-f]{128}$/),
  transaction_status: z.string().min(1).max(32),
  currency: z.string().optional(),
})

export type InternalPaymentStatus =
  | 'paid'
  | 'pending'
  | 'failed'
  | 'cancelled'
  | 'expired'

const INTERNAL_STATUS_MAP: Record<string, InternalPaymentStatus> = {
  capture: 'paid',
  settlement: 'paid',
  pending: 'pending',
  deny: 'failed',
  cancel: 'cancelled',
  expire: 'expired',
}

export function mapMidtransStatus(
  status: MidtransStatus,
): InternalPaymentStatus {
  const key = status.transaction_status.toLowerCase()
  if (!Object.hasOwn(INTERNAL_STATUS_MAP, key)) {
    throw new Error(
      `Unknown Midtrans transaction_status: ${status.transaction_status}`,
    )
  }
  return INTERNAL_STATUS_MAP[key]
}
