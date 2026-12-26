/**
 * Authoritative server clock for entitlement decisions.
 * Production always reads the real clock; tests inject a fixed instant so
 * trial expiry can be verified deterministically. Browser time is never read.
 */
let provider: (() => Date) | null = null

export function setEntitlementClock(next: (() => Date) | null): void {
  provider = next
}

export function authoritativeNow(): Date {
  return provider === null ? new Date() : provider()
}
