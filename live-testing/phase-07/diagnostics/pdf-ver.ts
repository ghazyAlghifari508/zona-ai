import postgres from 'postgres'
const sql = postgres(process.env.DATABASE_URL as string, { prepare: false })
const conv='61dfc043-14f1-4e2f-bb1d-2529651a2f2f'
const r = await sql`select a.id, a.title, a.kind, count(av.id)::int as versions from artifacts a left join artifact_versions av on av.artifact_id=a.id where a.conversation_id=${conv} and a.kind in ('pdf','docx','xlsx') group by a.id,a.title,a.kind order by max(a.updated_at) desc`
const runs = await sql`select id, status, created_at from generation_runs where conversation_id=${conv} order by created_at desc limit 2`
console.log(JSON.stringify({ r, runs }))
await sql.end()
