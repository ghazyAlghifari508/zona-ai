/** Phase 07: compare a downloaded file's md5 with artifact version content in DB. */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import postgres from 'postgres'

const artifactId = process.argv[2]
const filePath = process.argv[3]
if (!artifactId || !filePath) {
  console.error('usage: hash-artifact.ts <artifactId> <downloadedFile>')
  process.exit(2)
}
const sql = postgres(process.env.DATABASE_URL ?? '', { max: 1, prepare: false })
try {
  const fileBytes = readFileSync(filePath)
  const fileHash = createHash('md5').update(fileBytes).digest('hex')
  console.log(`FILE ${filePath} size=${fileBytes.length} md5=${fileHash}`)
  const versions = await sql`select version, content from artifact_versions where artifact_id=${artifactId} order by version asc`
  for (const v of versions) {
    const content = typeof v.content === 'string' ? v.content : JSON.stringify(v.content)
    const dbHash = createHash('md5').update(content).digest('hex')
    console.log(`DB   v${v.version} len=${content.length} md5=${dbHash} match=${dbHash === fileHash}`)
  }
} finally {
  await sql.end()
}
