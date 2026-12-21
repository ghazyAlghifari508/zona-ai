/**
 * Provider-neutral payment states shared by every payment integration.
 * The stored `payments.status` column uses these values.
 */
export type InternalPaymentStatus =
  | 'paid'
  | 'pending'
  | 'failed'
  | 'cancelled'
  | 'expired'

export const TERMINAL_PAYMENT_STATUSES: readonly InternalPaymentStatus[] = [
  'paid',
  'failed',
  'cancelled',
  'expired',
]

export function isTerminalPaymentStatus(status: string): boolean {
  return (TERMINAL_PAYMENT_STATUSES as readonly string[]).includes(status)
}
