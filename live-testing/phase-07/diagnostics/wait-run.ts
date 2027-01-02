/**
 * Phase 07 harness: wait until the newest generation run(s) for a conversation
 * reach a terminal status. READ-ONLY polling — does not trigger generation.
 *
 * Usage: bun run wait-run.ts <conversationId> [timeoutSec=240] [lookbackSec=25]
 * Prints final run/artifact/credit summary as JSON.
 */
import postgres from 'postgres'

const convId = process.argv[2]
const timeoutSec = Number(process.argv[3] ?? 240)
const lookbackSec = Number(process.argv[4] ?? 25)
if (!convId) {
  console.error('usage: wait-run.ts <conversationId> [timeoutSec] [lookbackSec]')
  process.exit(2)
}

const sql = postgres(process.env.DATABASE_URL ?? '', { max: 1, prepare: false })
const deadline = Date.now() + timeoutSec * 1000
const since = new Date(Date.now() - lookbackSec * 1000)

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

try {
  let last: unknown = null
  while (Date.now() < deadline) {
    const runs = await sql`
      select id, model_id, skill_id, status, error, latency_ms, created_at
      from generation_runs
      where conversation_id = ${convId} and created_at >= ${since}
      order by created_at asc`
    last = runs
    if (runs.length > 0 && runs.every((r) => ['completed', 'failed', 'cancelled', 'error'].includes(r.status))) {
      const arts = await sql`select id, kind, title from artifacts where conversation_id=${convId} order by created_at asc`
      const credits = await sql`select amount, type, balance_after, description from credit_transactions where created_at >= ${since} and user_id=(select user_id from conversations where id=${convId}) order by created_at asc`
      console.log(JSON.stringify({ terminal: true, runs, artifacts: arts, credits }, null, 2))
      process.exit(0)
    }
    await sleep(2000)
  }
  const arts = await sql`select id, kind, title from artifacts where conversation_id=${convId} order by created_at asc`
  console.log(JSON.stringify({ terminal: false, reason: 'timeout', lastRuns: last, artifacts: arts }, null, 2))
  process.exit(1)
} catch (e) {
  console.error('WAIT_RUN_ERROR', e)
  process.exitCode = 1
} finally {
  await sql.end()
}
