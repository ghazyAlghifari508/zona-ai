import postgres from 'postgres'
const sql = postgres(process.env.DATABASE_URL as string, { prepare: false })
const r = await sql`select av.version, av.revision_origin, (av.source_version_id is not null) as has_src, av.design_meta from artifact_versions av where av.artifact_id = '0fe134ff-1d72-40bc-898c-f7383e0a98e4' order by av.version`
console.log(JSON.stringify(r, null, 1))
await sql.end()
