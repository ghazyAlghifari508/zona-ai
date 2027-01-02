/**
 * Phase 07 robust waiter: resolves when the run triggered just now is terminal.
 * Handles rows inserted at start (running) or at completion (terminal), and
 * fast runs that finish before the waiter starts. READ-ONLY polling.
 *
 * Usage: bun run wait-new-run.ts <conversationId> [timeoutSec=240]
 */
import postgres from 'postgres'

const convId = process.argv[2]
const timeoutSec = Number(process.argv[3] ?? 240)
if (!convId) {
  console.error('usage: wait-new-run.ts <conversationId> [timeoutSec]')
  process.exit(2)
}
const sql = postgres(process.env.DATABASE_URL ?? '', { max: 1, prepare: false })
const deadline = Date.now() + timeoutSec * 1000
const startedAt = Date.now()
const FRESH_MS = 180_000
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const TERMINAL = new Set(['completed', 'failed', 'cancelled', 'error'])

type RunRow = {
  id: string
  model_id: string
  skill_id: string | null
  status: string
  error: unknown
  latency_ms: number | null
  created_at: Date
}

try {
  let targetId: string | null = null
  while (Date.now() < deadline) {
    const newest = await sql<RunRow[]>`select id, model_id, skill_id, status, error, latency_ms, created_at from generation_runs where conversation_id=${convId} order by created_at desc limit 1`
    const run = newest[0]
    if (run) {
      const fresh = run.created_at.getTime() >= startedAt - FRESH_MS
      if (!targetId && !TERMINAL.has(run.status)) targetId = run.id
      const isTarget = targetId ? run.id === targetId : fresh
      if (TERMINAL.has(run.status) && isTarget) {
        const arts = await sql`select id, kind, title from artifacts where conversation_id=${convId} order by created_at asc`
        const credits = await sql`select amount, type, balance_after, description from credit_transactions where user_id=(select user_id from conversations where id=${convId}) and created_at >= ${new Date(startedAt - FRESH_MS)} order by created_at asc`
        console.log(JSON.stringify({ terminal: true, run, artifacts: arts, credits }, null, 2))
        process.exit(run.status === 'completed' ? 0 : 2)
      }
    }
    await sleep(2000)
  }
  const newest = await sql<RunRow[]>`select id, status, created_at from generation_runs where conversation_id=${convId} order by created_at desc limit 1`
  console.log(JSON.stringify({ terminal: false, reason: 'timeout', newest: newest[0] ?? null }, null, 2))
  process.exit(1)
} catch (e) {
  console.error('WAIT_NEW_RUN_ERROR', e)
  process.exitCode = 1
} finally {
  await sql.end()
}
