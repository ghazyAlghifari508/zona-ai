import { defineConfig } from 'drizzle-kit'
import { databaseConnectionUrl } from './src/lib/db/connection-url'

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/lib/db/schema.ts',
  out: './src/lib/db/migrations',
  dbCredentials: {
    url: databaseConnectionUrl(process.env.DATABASE_URL, process.env.NODE_ENV === 'production'),
  },
})
