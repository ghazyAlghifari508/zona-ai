import { z } from 'zod'

export const databaseUrlSchema = z
  .string()
  .url()
  .refine(
    (value) => value.startsWith('postgresql://'),
    'DATABASE_URL must start with postgresql://',
  )

export function databaseConnectionUrl(
  value: unknown,
  production: boolean,
  localContainer = false,
): string {
  const url = new URL(databaseUrlSchema.parse(value))
  if (localContainer) {
    if (
      url.hostname !== '127.0.0.1' ||
      url.port !== '5432' ||
      url.pathname !== '/zonallm' ||
      url.username !== 'zona_app' ||
      !url.password ||
      url.search ||
      url.hash
    ) {
      throw new Error('Invalid combined container database connection')
    }
    url.searchParams.set('sslmode', 'disable')
  } else if (production) {
    url.searchParams.set('sslmode', 'verify-full')
  }
  return url.toString()
}
