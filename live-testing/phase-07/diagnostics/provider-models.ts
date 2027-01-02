/**
 * Phase 07 read-only provider connectivity diagnostic.
 * Intersects the dynamic model_catalog (active) with what 9Router actually
 * serves on GET /v1/models. Never prints the API key.
 */
import postgres from 'postgres'

const base = process.env.NINE_ROUTER_BASE_URL ?? 'http://localhost:20128/v1'
const key = process.env.NINE_ROUTER_API_KEY ?? ''

const res = await fetch(`${base}/models`, {
  headers: { authorization: `Bearer ${key}` },
})
console.log(`9Router GET ${base}/models -> HTTP ${res.status}`)
if (!res.ok) {
  console.log(await res.text().catch(() => ''))
  process.exit(1)
}
const json = (await res.json()) as { data?: Array<{ id: string }> }
const routerIds = new Set((json.data ?? []).map((m) => m.id))
console.log(`router serves ${routerIds.size} model ids`)

const sql = postgres(process.env.DATABASE_URL ?? '', { max: 1, prepare: false })
try {
  const rows = await sql`
    select c.id, c.display_name, c.access_mode, c.credit_tier,
           c.credit_cost_min, c.credit_cost_max, s.is_active, s.status
    from model_catalog c
    left join model_settings s on s.model_id = c.id
    where s.is_active = true and s.status = 'active'
    order by c.intelligence_index desc nulls last`
  console.log(`\nACTIVE CATALOG vs ROUTER (${rows.length}):`)
  for (const r of rows) {
    const routable = routerIds.has(r.id)
    console.log(
      `${routable ? 'ROUTABLE ' : 'MISSING  '} | ${r.id} | ${r.display_name} | ${r.access_mode}/${r.credit_tier} | ${r.credit_cost_min}-${r.credit_cost_max}cr`,
    )
  }
  const routerOnly = [...routerIds].filter(
    (id) => !rows.some((r) => r.id === id),
  )
  console.log(`\nRouter ids not in active catalog (${routerOnly.length}):`)
  for (const id of routerOnly.slice(0, 60)) console.log(`  + ${id}`)
} finally {
  await sql.end()
}
