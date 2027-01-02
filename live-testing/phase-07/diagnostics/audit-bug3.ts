import postgres from 'postgres'

const envText = await Bun.file('.env').text()
const connectionString = envText
  .split(/\r?\n/)
  .find((line) => line.startsWith('DATABASE_URL='))
  ?.slice('DATABASE_URL='.length)
if (!connectionString) throw new Error('DATABASE_URL is missing from .env')

const sql = postgres(connectionString, { max: 1, onnotice: () => {} })

const cid = 'c29802fa-01e0-4551-b66d-f470aff1621f'
const arts = await sql`
  select a.id, a.title, (select count(*) from artifact_versions v where v.artifact_id = a.id)::int as versions
  from artifacts a
  where a.conversation_id = ${cid}
  order by a.created_at
`
console.log('=== artifacts in BUG-3 conversation ===')
for (const a of arts) console.log(a.versions, a.id.slice(0, 8), a.title)

const runs = await sql`
  select id, status, error::text as err
  from generation_runs
  where conversation_id = ${cid}
  order by created_at desc
  limit 4
`
console.log('=== recent runs ===')
for (const r of runs) console.log(r.status, r.id.slice(0, 8), (r.err ?? '').slice(0, 120))
await sql.end()
