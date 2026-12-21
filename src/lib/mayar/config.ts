import { env } from '../env.server'

if (typeof window !== 'undefined') {
  throw new Error('src/lib/mayar/config.ts is server-only')
}

export const MAYAR_SANDBOX_BASE_URL = 'https://api.mayar.io/hl/v2'
export const MAYAR_PRODUCTION_BASE_URL = 'https://api.mayar.id/hl/v2'

export type MayarEnvironment = 'sandbox' | 'production'

export interface MayarCredentials {
  apiKey: string
  baseUrl: string
}

/** Documented hosts, with an optional explicit override for proxies. */
export function getMayarBaseUrl(
  environment: MayarEnvironment,
  override?: string,
): string {
  if (override) return override.replace(/\/+$/, '')
  return environment === 'production'
    ? MAYAR_PRODUCTION_BASE_URL
    : MAYAR_SANDBOX_BASE_URL
}

/**
 * API credentials are enough for settlement of existing payments even when
 * new checkout is disabled, mirroring the Midtrans key retention rule.
 */
export function mayarCredentials(): MayarCredentials | null {
  const apiKey = env.MAYAR_API_KEY
  if (!apiKey) return null
  return {
    apiKey,
    baseUrl: getMayarBaseUrl(env.MAYAR_ENVIRONMENT, env.MAYAR_API_BASE_URL),
  }
}

export function isMayarConfigured(): boolean {
  return mayarCredentials() !== null
}

/** New hosted checkout requires both the API key and the Mayar switch. */
export function isMayarCheckoutEnabled(): boolean {
  return env.MAYAR_ENABLED === 'true' && isMayarConfigured()
}
