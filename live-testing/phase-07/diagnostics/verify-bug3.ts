import postgres from 'postgres'
const sql = postgres(process.env.DATABASE_URL as string, { prepare: false })
const conv = 'c29802fa-01e0-4551-b66d-f470aff1621f'
const arts = await sql`select a.id, a.title, a.kind, count(av.id)::int as versions, max(av.created_at) as last from artifacts a left join artifact_versions av on av.artifact_id=a.id where a.conversation_id=${conv} group by a.id,a.title,a.kind order by a.created_at`
const runs = await sql`select id, model_id, status, created_at from generation_runs where conversation_id=${conv} order by created_at desc limit 3`
console.log(JSON.stringify({ artifacts: arts, runs }, null, 1))
await sql.end()
