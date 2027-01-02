const key = process.env.NINE_ROUTER_API_KEY ?? ''
const url = 'http://localhost:20128/v1/chat/completions'
for (const m of ['cx/gpt-5.6-luna', 'cx/gpt-6-luna']) {
  const t = Date.now()
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ model: m, messages: [{ role: 'user', content: 'Reply with the single word: ok' }], max_tokens: 20 }) })
    const j = await res.json()
    console.log(m, res.status, (j.choices?.[0]?.message?.content ?? JSON.stringify(j).slice(0,140)), Date.now()-t+'ms')
  } catch (e) { console.log(m, 'ERR', String(e).slice(0,80)) }
}
