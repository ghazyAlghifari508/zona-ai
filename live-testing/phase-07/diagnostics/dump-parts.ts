/**
 * Phase 07: dump generation_runs.content_parts for a conversation to a JSON file
 * and print a compact summary of part types / component kinds / fallback reasons.
 * Read-only. Usage: bun run dump-parts.ts <conversationId> [runIndex=-1]
 */
import { writeFileSync } from 'node:fs'
import postgres from 'postgres'

const convId = process.argv[2]
const runIndexArg = process.argv[3]
if (!convId) {
  console.error('usage: dump-parts.ts <conversationId> [runIndex]')
  process.exit(2)
}
const sql = postgres(process.env.DATABASE_URL ?? '', { max: 1, prepare: false })
try {
  const runs = await sql`select id, model_id, status, content, content_parts, created_at from generation_runs where conversation_id=${convId} order by created_at asc`
  const idx = runIndexArg ? Number(runIndexArg) : runs.length - 1
  const run = runs[idx]
  if (!run) {
    console.log('NO RUN at index', idx, 'count', runs.length)
    process.exit(0)
  }
  const outPath = new URL(`./${convId}-run${idx}-parts.json`, import.meta.url)
  writeFileSync(outPath, JSON.stringify({ runId: run.id, model: run.model_id, status: run.status, content: run.content, parts: run.content_parts }, null, 2))
  console.log(`RUN ${idx} id=${run.id} status=${run.status} contentLen=${(run.content ?? '').length} parts=${Array.isArray(run.content_parts) ? run.content_parts.length : typeof run.content_parts}`)
  console.log('RAW CONTENT:\n', (run.content ?? '').slice(0, 1200))
  const parts = run.content_parts
  if (Array.isArray(parts)) {
    parts.forEach((p: unknown, i: number) => {
      const part = p as Record<string, unknown>
      const summary: Record<string, unknown> = { i, type: part.type }
      if (part.type === 'ui') {
        const spec = part.spec as Record<string, unknown> | undefined
        summary.specVersion = spec?.version
        summary.rootType = (spec?.root as Record<string, unknown> | undefined)?.type
        summary.componentCount = JSON.stringify(spec).match(/"type":"[A-Z][A-Za-z]+"/g)?.length
      }
      if (part.type === 'visual') {
        const spec = part.spec as Record<string, unknown> | undefined
        summary.kind = spec?.kind
        summary.title = spec?.title
      }
      if (part.type === 'ui-fallback' || part.type === 'visual-fallback') {
        summary.reason = part.reason
        summary.message = part.message
        summary.raw = JSON.stringify(part).slice(0, 500)
      }
      if (part.type === 'text') summary.textLen = String(part.text ?? '').length
      console.log('PART', JSON.stringify(summary))
    })
  }
  console.log('FULL JSON ->', decodeURIComponent(outPath.pathname.replace(/^\//, '')))
} finally {
  await sql.end()
}
