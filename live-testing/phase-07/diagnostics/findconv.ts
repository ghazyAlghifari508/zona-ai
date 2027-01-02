import postgres from 'postgres'
const sql = postgres(process.env.DATABASE_URL as string, { prepare: false })
const r = await sql`select a.conversation_id, a.title, a.kind, count(av.id) as versions from artifacts a left join artifact_versions av on av.artifact_id = a.id where a.kind = 'design-canvas' group by a.id, a.conversation_id, a.title, a.kind order by max(a.updated_at) desc limit 6`
console.log(JSON.stringify(r))
await sql.end()
