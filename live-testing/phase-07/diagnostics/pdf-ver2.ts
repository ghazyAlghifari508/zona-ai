import postgres from 'postgres'
const sql = postgres(process.env.DATABASE_URL as string, { prepare: false })
const r = await sql`select version, revision_origin, (source_version_id is not null) as bound_to_source, change_summary from artifact_versions where artifact_id='724de0d2-6c1d-449d-9865-2cd3a26685f0' order by version`
console.log(JSON.stringify(r, null, 1))
await sql.end()
