/**
 * Phase 07 authoritative conversation/artifact/credit state (read-only).
 * Usage:
 *   bun run conv-state.ts                 # latest conversation
 *   bun run conv-state.ts <conversationId>
 *   bun run conv-state.ts --credits       # just credit balance + recent tx
 */
import postgres from 'postgres'

const sql = postgres(process.env.DATABASE_URL ?? '', { max: 1, prepare: false })
const arg = process.argv[2]
const creditsOnly = arg === '--credits'

try {
  const user = await sql`select id, email, credits, trial_credits, plan_id, role from users where role='admin' order by created_at asc limit 1`
  const u = user[0]
  console.log(
    `USER ${u.email.replace(/^(.{2}).*(@.*)$/, '$1***$2')} plan=${u.plan_id} role=${u.role} credits=${u.credits} trial=${u.trial_credits}`,
  )

  if (creditsOnly) {
    const tx = await sql`select amount, type, model_id, balance_after, description, created_at from credit_transactions where user_id=${u.id} order by created_at desc limit 14`
    console.log('RECENT CREDIT TX (newest first):')
    for (const t of tx) {
      console.log(
        `  ${t.created_at.toISOString()} ${t.amount > 0 ? '+' : ''}${t.amount} [${t.type}] model=${t.model_id ?? '-'} bal=${t.balance_after} ${t.description ?? ''}`,
      )
    }
    process.exit(0)
  }

  let convId = arg
  if (!convId) {
    const latest = await sql`select id from conversations where user_id=${u.id} order by updated_at desc nulls last limit 1`
    convId = latest[0]?.id
  }
  if (!convId) {
    console.log('NO CONVERSATION')
    process.exit(0)
  }
  const conv = await sql`select id, title, created_at, updated_at from conversations where id=${convId}`
  console.log(`\nCONVERSATION ${convId}`)
  if (conv[0]) console.log(`  title=${JSON.stringify(conv[0].title)} updated=${conv[0].updated_at?.toISOString?.() ?? conv[0].updated_at}`)

  const msgs = await sql`select id, role, length(content) as len, created_at from messages where conversation_id=${convId} order by created_at asc`
  console.log(`MESSAGES (${msgs.length}):`)
  for (const m of msgs) console.log(`  [${m.role}] len=${m.len} at=${m.created_at.toISOString()}`)

  const runs = await sql`select id, model_id, skill_id, status, prompt_tokens, completion_tokens, total_tokens, latency_ms, error, created_at from generation_runs where conversation_id=${convId} order by created_at asc`
  console.log(`GENERATION RUNS (${runs.length}):`)
  for (const r of runs) {
    let errCode = '-'
    if (r.error && typeof r.error === 'object' && 'code' in r.error) {
      const code = r.error.code
      if (typeof code === 'string') errCode = code
    }
    console.log(
      `  ${r.status} skill=${r.skill_id ?? '-'} model=${r.model_id} tokens=${r.prompt_tokens}/${r.completion_tokens}/${r.total_tokens} latency=${r.latency_ms ?? '?'}ms err=${errCode} at=${r.created_at.toISOString()}`,
    )
  }

  const credits = await sql`select amount, type, model_id, balance_after, description, created_at from credit_transactions where generation_run_id in (select id from generation_runs where conversation_id=${convId}) order by created_at asc`
  if (credits.length) {
    console.log(`CREDIT TX FOR CONVERSATION (${credits.length}):`)
    for (const c of credits) console.log(`  ${c.amount > 0 ? '+' : ''}${c.amount} [${c.type}] bal=${c.balance_after} ${c.description ?? ''}`)
  }

  const arts = await sql`select id, kind, title, current_version_id, created_at from artifacts where conversation_id=${convId} order by created_at asc`
  console.log(`ARTIFACTS (${arts.length}):`)
  for (const a of arts) {
    const vers = await sql`select id, version, version as content_len, created_at from artifact_versions where artifact_id=${a.id} order by version asc`
    console.log(`  ${a.kind} "${a.title}" id=${a.id} currentV=${a.current_version_id}`)
    for (const v of vers) console.log(`      v${v.version} id=${v.id} contentLen=${v.content_len} at=${v.created_at.toISOString()}`)
  }
} catch (e) {
  console.error('CONV_STATE_ERROR', e)
  process.exitCode = 1
} finally {
  await sql.end()
}
