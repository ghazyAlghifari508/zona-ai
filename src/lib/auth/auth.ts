import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { tanstackStartCookies } from 'better-auth/tanstack-start'
import { initializeTrialAfterAccountCreation } from '../../server/core/trial'
import { db } from '../db/index'
import { env } from '../env.server'
import { logServerFailure } from '../utils/server-log'

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/auth/auth.ts is server-only — do not import on the client',
  )
}

const initialAdminEmails = new Set(
  env.ADMIN_EMAILS.split(',')
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
)
const production = env.NODE_ENV === 'production'

export const auth = betterAuth({
  baseURL: new URL(env.BETTER_AUTH_URL).origin,
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins:
    env.NODE_ENV === 'development'
      ? ['http://localhost:*', 'http://127.0.0.1:*']
      : [new URL(env.APP_URL).origin],
  database: drizzleAdapter(db, { provider: 'pg', usePlural: true }),
  logger: production
    ? { level: 'error', log: () => logServerFailure('auth.runtime_failed') }
    : undefined,
  onAPIError: production
    ? {
        onError: (error) => {
          if (
            typeof error === 'object' &&
            error !== null &&
            'statusCode' in error &&
            typeof error.statusCode === 'number' &&
            error.statusCode < 500
          )
            return
          logServerFailure('auth.request_failed')
        },
      }
    : undefined,
  emailAndPassword: { enabled: false },
  user: {
    additionalFields: {
      role: { type: 'string', defaultValue: 'user', input: false },
      banned: { type: 'boolean', defaultValue: false, input: false },
      banReason: { type: 'string', required: false, input: false },
      banExpires: { type: 'date', required: false, input: false },
    },
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          if (
            user.emailVerified &&
            initialAdminEmails.has(user.email.toLowerCase())
          ) {
            return { data: { ...user, role: 'admin' } }
          }
        },
        /**
         * Runs once, after the user row commits and before the session exists.
         * The trial module is idempotent, so a repeated or concurrent OAuth
         * callback cannot grant a second trial or duplicate credits.
         */
        after: async (user) => {
          await initializeTrialAfterAccountCreation(user.id)
        },
      },
    },
  },
  socialProviders: {
    google: {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
    },
  },
  plugins: [tanstackStartCookies()],
  session: {
    cookieName: 'zona_session',
    expiresIn: 60 * 60 * 24 * 30,
    cookieCache: { enabled: false },
  },
  advanced: {
    useSecureCookies: production,
  },
})
