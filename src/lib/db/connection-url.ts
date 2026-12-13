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
): string {
  const url = new URL(databaseUrlSchema.parse(value))
  if (production) url.searchParams.set('sslmode', 'verify-full')
  return url.toString()
}
