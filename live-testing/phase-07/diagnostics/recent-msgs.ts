import postgres from 'postgres'
const sql = postgres(process.env.DATABASE_URL as string, { prepare: false })
const conv='8198c39a-1b58-47e8-b68c-6dc0d9d26d07'
const m = await sql`select id, role, created_at, left(content,70) as head from messages where conversation_id=${conv} order by created_at desc limit 4`
console.log(JSON.stringify(m,null,1))
await sql.end()
