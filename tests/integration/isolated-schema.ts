import path from 'node:path'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import type { Sql } from 'postgres'

// Drizzle writes every foreign key against "public". Left as is, a test schema
// references and locks the shared tables, which deadlocks parallel test files.
export async function migrateIsolatedSchema(sql: Sql, schemaName: string) {
  const migrations = readMigrationFiles({
    migrationsFolder: path.resolve(process.cwd(), 'src/lib/db/migrations'),
  })
  await sql.begin(async (transaction) => {
    for (const migration of migrations) {
      for (const statement of migration.sql) {
        await transaction.unsafe(
          statement.replaceAll(
            'REFERENCES "public".',
            `REFERENCES "${schemaName}".`,
          ),
        )
      }
    }
  })
}
