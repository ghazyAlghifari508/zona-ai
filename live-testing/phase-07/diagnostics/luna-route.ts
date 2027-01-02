import postgres from 'postgres'
const sql = postgres(process.env.DATABASE_URL as string, { prepare: false })
const r = await sql`select id, router_model_id, display_name, provider, access_mode, category from model_catalog where display_name ilike '%luna%'`
console.log(JSON.stringify(r, null, 1))
await sql.end()
