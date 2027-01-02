/**
 * Phase 07 preflight: minimal real chat-completion smoke per candidate model
 * via 9Router. Does NOT touch ZonaLLM credits or replace UI scenarios.
 * Usage: bun run model-smoke.ts [id1 id2 ...]
 */
const base = process.env.NINE_ROUTER_BASE_URL ?? 'http://localhost:20128/v1'
const key = process.env.NINE_ROUTER_API_KEY ?? ''

const candidates = process.argv.slice(2).length
  ? process.argv.slice(2)
  : [
      'cc/claude-opus-5-5',
      'cc/claude-sonnet-5-5',
      'cx/gpt-6.2-sol',
      'cx/gpt-6.1-sol',
      'ag/gemini-4-hydrogen-high',
      'ag/gemini-helium-high',
      'zro-prod/zro/deepseek-v4.1-flash',
      'wus-prod/alibaba/qwen3.8-flash:free',
      'tokenharbor/mimo-v2.6-flash:free',
      'gh/gpt-4.1',
      'gh/gpt-4o',
    ]

for (const model of candidates) {
  const started = Date.now()
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Reply with exactly: ok' }],
        max_tokens: 16,
        stream: false,
      }),
      signal: AbortSignal.timeout(30000),
    })
    const ms = Date.now() - started
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      let detail = text.slice(0, 220)
      try {
        const j = JSON.parse(text) as { error?: { message?: string } }
        detail = j.error?.message ?? detail
      } catch {}
      console.log(`FAIL  ${model} HTTP ${res.status} ${ms}ms :: ${detail.replace(/\s+/g, ' ').slice(0, 200)}`)
      continue
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>
      model?: string
      usage?: { total_tokens?: number }
    }
    const content = json.choices?.[0]?.message?.content?.trim().slice(0, 40) ?? ''
    console.log(`OK    ${model} ${ms}ms tokens=${json.usage?.total_tokens ?? '?'} reply=${JSON.stringify(content)}`)
  } catch (e) {
    console.log(`ERROR ${model} ${Date.now() - started}ms :: ${(e as Error).message}`)
  }
}
