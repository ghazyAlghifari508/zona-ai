const key = process.env.NINE_ROUTER_API_KEY ?? ''
const url = 'http://localhost:20128/v1/chat/completions'
const models = ['cx/gpt-5.6-luna', 'cx/gpt-6-luna']
for (const m of models) {
  for (const withTools of [false, true]) {
    const t = Date.now()
    try {
      const body: Record<string, unknown> = { model: m, messages: [{ role: 'user', content: 'Say ok' }], max_tokens: 30 }
      if (withTools) body.tools = [{ type: 'function', function: { name: 'ping', description: 'ping', parameters: { type: 'object', properties: {}, additionalProperties: false } } }]
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body) })
      const j = await res.json() as any
      console.log(m, withTools ? 'tools' : 'plain', res.status, (j.choices?.[0]?.message?.content ?? JSON.stringify(j).slice(0,90)), Date.now()-t+'ms')
    } catch (e) { console.log(m, withTools?'tools':'plain', 'ERR', String(e).slice(0,70)) }
  }
}
