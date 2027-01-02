import postgres from 'postgres'
const sql = postgres(process.env.DATABASE_URL as string, { prepare: false })
const r = await sql`select a.id, a.title, a.conversation_id, a.kind, count(av.id)::int as versions from artifacts a left join artifact_versions av on av.artifact_id=a.id where a.kind in ('pdf','docx','xlsx') group by a.id,a.title,a.conversation_id,a.kind order by max(a.updated_at) desc limit 6`
console.log(JSON.stringify(r, null, 1))
await sql.end()
