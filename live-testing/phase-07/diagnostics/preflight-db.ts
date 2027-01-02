/**
 * Phase 07 read-only preflight diagnostic.
 * Prints non-secret database state needed before live testing.
 * Never mutates data. Run: bun run live-testing/phase-07/diagnostics/preflight-db.ts
 */
import postgres from 'postgres'

const sql = postgres(process.env.DATABASE_URL ?? '', { max: 1, prepare: false })

function maskEmail(email: string): string {
  const [name, domain] = email.split('@')
  if (!domain) return '***'
  const head = name.slice(0, Math.min(2, name.length))
  return `${head}${'*'.repeat(Math.max(1, name.length - 2))}@${domain}`
}

try {
  const users = await sql`
    select id, name, email, role, credits, trial_credits, plan_id, banned, created_at
    from users order by created_at asc`
  console.log(`\n== USERS (${users.length}) ==`)
  for (const u of users) {
    console.log(
      `- ${maskEmail(u.email)} | name=${u.name ?? ''} | role=${u.role} | plan=${u.plan_id} | credits=${u.credits} | trial=${u.trial_credits} | banned=${u.banned} | id=${u.id}`,
    )
  }

  const sessions = await sql`select count(*)::int as n, max(expires_at) as latest_expiry from sessions`
  console.log(`\n== SESSIONS == total=${sessions[0].n} latestExpiry=${sessions[0].latest_expiry}`)

  const models = await sql`
    select c.id, c.display_name, c.provider, c.vendor, c.access_mode, c.credit_tier,
           c.credit_cost_min, c.credit_cost_max, s.is_active, s.status
    from model_catalog c
    left join model_settings s on s.model_id = c.id
    order by s.is_active desc nulls last, c.intelligence_index desc nulls last`
  const active = models.filter((m) => m.is_active === true && m.status === 'active')
  console.log(`\n== MODELS == catalog=${models.length} active=${active.length}`)
  for (const m of active) {
    console.log(
      `- ${m.id} | ${m.display_name} | ${m.provider}/${m.vendor} | access=${m.access_mode} | tier=${m.credit_tier} | cost=${m.credit_cost_min}-${m.credit_cost_max}`,
    )
  }
  const inactive = models.filter((m) => !(m.is_active === true && m.status === 'active'))
  console.log(`-- inactive/other (${inactive.length}) --`)
  for (const m of inactive.slice(0, 50)) {
    console.log(`   x ${m.id} | active=${m.is_active} status=${m.status}`)
  }

  const aliases = await sql`select alias, model_id from model_aliases order by alias`
  console.log(`\n== ALIASES (${aliases.length}) ==`)
  for (const a of aliases) console.log(`- ${a.alias} -> ${a.model_id}`)

  const conv = await sql`select count(*)::int n from conversations`
  const art = await sql`select count(*)::int n from artifacts`
  const ver = await sql`select count(*)::int n from artifact_versions`
  const msg = await sql`select count(*)::int n from messages`
  console.log(`\n== CONTENT == conversations=${conv[0].n} messages=${msg[0].n} artifacts=${art[0].n} versions=${ver[0].n}`)

  const mig = await sql`select count(*)::int n from drizzle.__drizzle_migrations`
  console.log(`\n== MIGRATIONS == applied rows=${mig[0].n}`)

  const ext = await sql`select extname, extversion from pg_extension where extname in ('vector','pgcrypto') order by extname`
  console.log(`== EXTENSIONS == ${ext.map((e) => `${e.extname}@${e.extversion}`).join(', ')}`)
} catch (err) {
  console.error('PREFLIGHT_DB_ERROR', err)
  process.exitCode = 1
} finally {
  await sql.end()
}
