import type { InternalPaymentStatus } from '../payments/status'

/**
 * Maps documented Mayar transaction statuses
 * (`paid`, `unpaid`, `created`, `expired`) to internal states.
 * Unknown values return null and never grant benefits.
 */
export function mapMayarTransactionStatus(
  raw: string,
): InternalPaymentStatus | null {
  switch (raw.trim().toLowerCase()) {
    case 'paid':
      return 'paid'
    case 'unpaid':
    case 'created':
      return 'pending'
    case 'expired':
      return 'expired'
    default:
      return null
  }
}

/**
 * Maps documented payment request statuses (`unpaid`, `paid`, `closed`).
 */
export function mapMayarPaymentRequestStatus(
  raw: string,
): InternalPaymentStatus | null {
  switch (raw.trim().toLowerCase()) {
    case 'paid':
      return 'paid'
    case 'unpaid':
      return 'pending'
    case 'closed':
      return 'cancelled'
    default:
      return null
  }
}
