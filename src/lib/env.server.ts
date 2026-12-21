import { z } from 'zod'
import { databaseUrlSchema } from './db/connection-url'
import { logServerFailure } from './utils/server-log'

if (typeof window !== 'undefined') {
  throw new Error('env.server.ts is server-only — do not import on the client')
}

const appOrigin = z
  .string()
  .url()
  .refine((value) => {
    if (!URL.canParse(value)) return false
    const url = new URL(value)
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash
    )
  }, 'Use an HTTP(S) origin without a path or credentials')

export const envSchema = z
  .object({
    DATABASE_URL: databaseUrlSchema,
    BETTER_AUTH_SECRET: z
      .string()
      .min(32, 'BETTER_AUTH_SECRET must be at least 32 characters'),
    BETTER_AUTH_URL: appOrigin,
    GOOGLE_CLIENT_ID: z
      .string()
      .min(1)
      .refine((v) => /^[a-z0-9-]+\.apps\.googleusercontent\.com$/.test(v), {
        message: 'GOOGLE_CLIENT_ID must be a Google OAuth client ID',
      }),
    GOOGLE_CLIENT_SECRET: z
      .string()
      .min(10, 'GOOGLE_CLIENT_SECRET must be at least 10 characters'),
    NINE_ROUTER_BASE_URL: z
      .string()
      .url()
      .refine((v) => v.endsWith('/v1'), {
        message: 'NINE_ROUTER_BASE_URL must end with /v1',
      }),
    NINE_ROUTER_API_KEY: z.string().min(1, 'NINE_ROUTER_API_KEY is required'),
    R2_ACCOUNT_ID: z.string().min(1, 'R2_ACCOUNT_ID is required'),
    R2_ACCESS_KEY_ID: z.string().min(1, 'R2_ACCESS_KEY_ID is required'),
    R2_SECRET_ACCESS_KEY: z.string().min(1, 'R2_SECRET_ACCESS_KEY is required'),
    R2_BUCKET_NAME: z.string().min(1, 'R2_BUCKET_NAME is required'),
    R2_PUBLIC_URL: z.string().url().optional(),
    TAVILY_API_KEY: z
      .string()
      .startsWith('tvly-', 'TAVILY_API_KEY must start with tvly-'),
    PAYMENTS_ENABLED: z.enum(['true', 'false']).default('false'),
    MAYAR_ENABLED: z.enum(['true', 'false']).default('false'),
    MAYAR_ENVIRONMENT: z.enum(['sandbox', 'production']).default('sandbox'),
    MAYAR_API_KEY: z.preprocess(
      (value) =>
        typeof value === 'string' && value.trim() === '' ? undefined : value,
      z.string().trim().min(1).optional(),
    ),
    MAYAR_API_BASE_URL: z.preprocess(
      (value) =>
        typeof value === 'string' && value.trim() === '' ? undefined : value,
      z.string().url().optional(),
    ),
    MIDTRANS_SERVER_KEY: z.string().trim().min(1).optional(),
    MIDTRANS_CLIENT_KEY: z.string().trim().min(1).optional(),
    MIDTRANS_SIGNATURE_SECRET_KEY: z.string().trim().min(1).optional(),
    EMBEDDING_BASE_URL: z.string().url().optional(),
    EMBEDDING_API_KEY: z.string().trim().min(1).optional(),
    EMBEDDING_MODEL: z.string().trim().min(1).default('text-embedding-3-small'),
    MIDTRANS_IS_PRODUCTION: z.enum(['true', 'false']).default('false'),
    EXA_API_KEY: z.string().optional(),
    LANGFUSE_SECRET_KEY: z.string().optional(),
    LANGFUSE_PUBLIC_KEY: z.string().optional(),
    LANGFUSE_BASE_URL: z
      .string()
      .url()
      .optional()
      .default('https://cloud.langfuse.com'),
    APP_URL: appOrigin,
    ADMIN_EMAILS: z
      .string()
      .default('')
      .refine(
        (value) =>
          value === '' ||
          value
            .split(',')
            .every(
              (email) => z.string().email().safeParse(email.trim()).success,
            ),
        'ADMIN_EMAILS must contain comma-separated valid email addresses',
      ),
    NODE_ENV: z
      .enum(['development', 'production', 'test'])
      .default('development'),
    INFERENCE_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(6),
    GENERATION_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(900_000)
      .default(180_000),
    DOCUMENT_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(1),
    DOCUMENT_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(300_000)
      .default(60_000),
  })
  .superRefine((values, context) => {
    if (values.EMBEDDING_BASE_URL && URL.canParse(values.EMBEDDING_BASE_URL)) {
      const url = new URL(values.EMBEDDING_BASE_URL)
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      ) {
        context.addIssue({
          code: 'custom',
          path: ['EMBEDDING_BASE_URL'],
          message: 'Use an HTTP(S) API endpoint',
        })
      }
      if (
        values.NODE_ENV === 'production' &&
        URL.canParse(values.NINE_ROUTER_BASE_URL) &&
        url.origin !== new URL(values.NINE_ROUTER_BASE_URL).origin &&
        !values.EMBEDDING_API_KEY
      ) {
        context.addIssue({
          code: 'custom',
          path: ['EMBEDDING_API_KEY'],
          message: 'Use a dedicated key for a separate embedding provider',
        })
      }
    }
    if (values.MAYAR_API_BASE_URL && URL.canParse(values.MAYAR_API_BASE_URL)) {
      const url = new URL(values.MAYAR_API_BASE_URL)
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      ) {
        context.addIssue({
          code: 'custom',
          path: ['MAYAR_API_BASE_URL'],
          message: 'Use an HTTPS API base URL without credentials',
        })
      }
    }
    if (values.MAYAR_ENABLED === 'true' && !values.MAYAR_API_KEY) {
      context.addIssue({
        code: 'custom',
        path: ['MAYAR_API_KEY'],
        message: 'Required when Mayar checkout is enabled',
      })
    }
    if (values.PAYMENTS_ENABLED === 'true') {
      const midtransReady = Boolean(
        values.MIDTRANS_SERVER_KEY && values.MIDTRANS_CLIENT_KEY,
      )
      const mayarReady =
        values.MAYAR_ENABLED === 'true' && Boolean(values.MAYAR_API_KEY)
      if (!midtransReady && !mayarReady) {
        for (const field of [
          'MIDTRANS_SERVER_KEY',
          'MIDTRANS_CLIENT_KEY',
        ] as const) {
          if (!values[field])
            context.addIssue({
              code: 'custom',
              path: [field],
              message: 'Required for checkout (or enable Mayar instead)',
            })
        }
      }
    }
    if (
      values.MIDTRANS_SERVER_KEY &&
      (values.NODE_ENV === 'production' ||
        values.MIDTRANS_IS_PRODUCTION === 'true') &&
      !values.MIDTRANS_SIGNATURE_SECRET_KEY
    ) {
      context.addIssue({
        code: 'custom',
        path: ['MIDTRANS_SIGNATURE_SECRET_KEY'],
        message: 'Required for payment verification',
      })
    }
    if (values.NODE_ENV !== 'production') return
    if (!URL.canParse(values.APP_URL) || !URL.canParse(values.BETTER_AUTH_URL))
      return
    const appUrl = new URL(values.APP_URL)
    const authUrl = new URL(values.BETTER_AUTH_URL)
    if (appUrl.protocol !== 'https:' || appUrl.origin !== authUrl.origin) {
      context.addIssue({
        code: 'custom',
        path: ['APP_URL'],
        message: 'APP_URL and BETTER_AUTH_URL must share an HTTPS origin',
      })
    }
    if (!values.ADMIN_EMAILS) {
      context.addIssue({
        code: 'custom',
        path: ['ADMIN_EMAILS'],
        message: 'Configure at least one initial administrator',
      })
    }
    if (
      new Set(values.BETTER_AUTH_SECRET).size < 16 ||
      /^(?:change|replace|your)[-_]/i.test(values.BETTER_AUTH_SECRET)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['BETTER_AUTH_SECRET'],
        message: 'Use a randomly generated authentication secret',
      })
    }
  })

const parsed = envSchema.safeParse(process.env)
if (!parsed.success) {
  const fields = [
    ...new Set(parsed.error.issues.map((issue) => issue.path.join('.'))),
  ]
  logServerFailure('environment.initialization_failed', fields.join(','))
  throw new Error(`Invalid server environment: ${fields.join(', ')}`)
}
export const env = parsed.data

export type Env = z.infer<typeof envSchema>
