const key = process.env.NINE_ROUTER_API_KEY ?? ''
const url = 'http://localhost:20128/v1/chat/completions'
const big = 'A'.repeat(30000)
const cases: Array<[string, Record<string, unknown>]> = [
  ['small', { model: 'cx/gpt-6-luna', messages: [{ role: 'user', content: 'Say ok' }], max_tokens: 20 }],
  ['bigtext', { model: 'cx/gpt-6-luna', messages: [{ role: 'user', content: big }], max_tokens: 20 }],
  ['system+big', { model: 'cx/gpt-6-luna', messages: [{ role: 'system', content: 'You are helpful.' }, { role: 'user', content: big }], max_tokens: 20 }],
]
for (const [name, body] of cases) {
  const t = Date.now()
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body) })
    const j = await res.json() as any
    console.log(name, res.status, (j.choices?.[0]?.message?.content ?? JSON.stringify(j).slice(0,110)), Date.now()-t+'ms')
  } catch (e) { console.log(name, 'ERR', String(e).slice(0,70)) }
}
