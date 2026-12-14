import { drizzle } from 'drizzle-orm/postgres-js'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'

const client = postgres({
  host: '/data/runtime/postgres',
  database: 'zonallm',
  username: 'postgres',
  max: 1,
  connect_timeout: 5,
  onnotice: () => undefined,
})

try {
  await client`select pg_advisory_lock(1649290074, 4)`
  await client`create extension if not exists vector`
  await client`create extension if not exists pgcrypto`
  await client`set role zona_owner`
  await migrate(drizzle(client), {
    migrationsFolder: '/opt/deployment/migrations',
  })
} catch {
  console.error('PostgreSQL migration failed. Inspect the PostgreSQL logs.')
  process.exitCode = 1
} finally {
  await client.end()
}
