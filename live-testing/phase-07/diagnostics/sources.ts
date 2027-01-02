/** Phase 07: list persisted web_sources for a conversation (read-only). */
import postgres from 'postgres'
const convId = process.argv[2]
const sql = postgres(process.env.DATABASE_URL ?? '', { max: 1, prepare: false })
try {
  const rows = await sql`select ws.position, ws.title, ws.url, ws.score, ws.generation_run_id, gr.model_id
    from web_sources ws left join generation_runs gr on gr.id = ws.generation_run_id
    where ws.conversation_id = ${convId} order by ws.position asc`
  console.log(`WEB SOURCES (${rows.length}) for ${convId}`)
  for (const r of rows) console.log(`  #${r.position} [${r.model_id ?? '?'}] ${r.title?.slice(0, 90)}\n     ${r.url} (score=${r.score})`)
} finally {
  await sql.end()
}
