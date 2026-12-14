import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { databaseConnectionUrl } from './connection-url'
import * as schema from './schema'

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/db/index.ts is server-only — do not import on the client',
  )
}

const databaseUrl = databaseConnectionUrl(
  process.env.DATABASE_URL,
  process.env.NODE_ENV === 'production',
  process.env.ZONA_LOCAL_DATABASE === '1',
)
export const databaseClient = postgres(databaseUrl, {
  max: 10,
  connect_timeout: 5,
})

export const db = drizzle(databaseClient, { schema })

export type DatabaseTransaction = Parameters<
  Parameters<typeof db.transaction>[0]
>[0]
