import postgres from 'postgres'
const sql = postgres(process.env.DATABASE_URL as string, { prepare: false })
const r = await sql`select id, router_model_id, display_name, provider, credit_cost_min, credit_cost_max, capability_status from model_catalog where display_name ilike '%luna%' or router_model_id ilike '%luna%' order by display_name`
console.log(JSON.stringify(r, null, 1))
await sql.end()
