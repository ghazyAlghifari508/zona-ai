# Model Capability Probe — Evidence Report

Data collection only. No application source was modified; nothing was committed.

- **Probe date:** 2026-12-25
- **Gateway (9Router):** `http://localhost:20128/v1` (base URL from `NINE_ROUTER_BASE_URL`; auth via `NINE_ROUTER_API_KEY`)
- **Gateway reachable:** yes (`GET /v1/models` → HTTP 200)
- **Models listed by gateway:** 1482
- **Probed models:** 6 (across distinct upstream vendors)
- **Probe budget used:** see [Method](#method)

---

## Summary table

| Model identifier | Provider | Streaming | Markdown | Tool calling | Structured output | Observed limitations | Evidence (status/excerpt) | Status |
|---|---|---|---|---|---|---|---|---|
| `openrouter/openai/gpt-6.2-sol` | OpenAI | Yes | Yes | Yes | Yes | None | stream HTTP 200 deltas `1, 2, 3.`; md 200 table `| City | Country |`; tools 200 `get_time` args `{}`; json_schema 200 `{"answer":"forty-two"}` | VERIFIED |
| `openrouter/anthropic/claude-opus-5.6` | Anthropic (Claude) | Yes | Yes | Yes | Yes | None | stream 200 deltas `1, 2, 3`; md 200 table; tools 200 `get_time` args `{}`; json_schema 200 `{"answer":"forty-two"}` | VERIFIED |
| `openrouter/google/gemini-4-carbon` | Google | Partial | Yes* | Yes | Yes | Reasoning/token overhead: at `max_tokens` 120 text/structured returned empty with `finish_reason:"length"`; succeeded at 200. SSE stream yielded 4 chunks but no visible content delta in sampled chunks. | stream 200 4 chunks delta `''`; md 200 (120) `finish=length` empty → md 200 (200) table; tools 200 `get_time` args `{}`; json_schema 200 (200) `{"answer":"forty-two"}` | PARTIALLY VERIFIED |
| `gcli/grok-4.7` | xAI | Yes | Yes | Yes | Yes | None | stream 200 deltas `1\n2\n3`; md 200 table; tools 200 `get_time` args `{}`; json_schema 200 `{"answer":"forty-two"}` | VERIFIED |
| `openrouter/deepseek/deepseek-chat` | DeepSeek | Yes | Yes | Yes | Yes | None | stream 200 deltas `1 \n2 \n3`; md 200 table; tools 200 `get_time` args `{}`; json_schema 200 `{"answer":"forty-two"}` | VERIFIED |
| `openrouter/tencent/hy4.1-flash` | Tencent | Partial | No* | Yes | Yes | Text generation truncates to empty under `max_tokens<=200` (`finish_reason:"length"`), even with `thinking` disabled; structured output still succeeds. | stream 200 23 chunks delta `''`; md 200 (200) empty `finish=length`; tools 200 `get_time` args `{}`; json_schema 200 `{"answer":"forty-two"}` | PARTIALLY VERIFIED |

`*` Markdown verified for Gemini only at `max_tokens=200`; Tencent markdown not verifiable within the 200-token budget (truncation). Structured-output `json_schema` was accepted by every probed model, so the JSON-mode fallback was never needed.

### Per-capability notes

- **Streaming:** SSE `data:` deltas delivered for all 6 (HTTP 200). Gemini and Tencent produced chunks but no visible content delta in the sampled window (reasoning/tool-prefixed chunks); content was verifiable via non-stream responses.
- **Markdown:** 5/6 emitted a markdown table when asked. Tencent did not within the token budget.
- **Native tool calling:** All 6 returned a native `tool_calls` block (`get_time`, args `{}` — valid JSON). No pseudo-code/XML tool tags were observed.
- **Structured output:** All 6 honored `response_format: {"type":"json_schema", ...}` with `strict:true`, returning parseable `{"answer":"forty-two"}`.
- **JSON-mode fallback:** NOT TESTED — not needed, since `json_schema` was accepted on all probed models.

---

## Gateway metadata

`GET {base}/v1/models` → HTTP 200, `{"object":"list","data":[...]}`.

- **Total models listed:** 1482
- **Distinct `owned_by` groups:** 27 (`100-prod`, `cbai`, `cc`, `cf`, `clinepass`, `cmc`, `combo`, `cor-prod`, `cx`, `gcli`, `gh`, `ic-prod`, `kr`, `mmf`, `n`, `nous`, `nouseai-prod`, `nvidia`, `oc`, `octa-prod`, `oneapi-prod`, `openrouter`, `qd`, `tokenharbor`, `tokenrouter`, `wus-prod`, `zro-prod`)
- **Per-model capability metadata exposed by gateway:** `capabilities` object with `vision`, `pdf`, `audioInput`, `videoInput`, `imageOutput`, `audioOutput`, `search`, `tools`, `reasoning`, `thinkingFormat`, `thinkingCanDisable`, `thinkingRange`, (`thinkingEffortSupported` on some), `contextWindow`, `maxOutput`; plus top-level `context_length` and `max_completion_tokens`.
- The gateway metadata does **not** expose an explicit `structured_output` capability flag; structured output was therefore verified behaviorally.
- Note: several proxy routes returned **503** (e.g. `kr/claude-opus-5.5`, `wus-prod/tn/gemini-4-carbon:jailbreak`, `nous/tencent/hy4.1-flash`, `nvidia/bigcode/starcoder2-15b`, `tokenharbor/claude-opus-5.5`, `cc/claude-fable-5-2`) and one returned **410** deprecated (`cf/@cf/meta/llama-3.1-8b-instruct-awq`). These were classified as `PROVIDER_OUTAGE` / deprecated and were not used for capability probing.

---

## Method

- **Endpoint:** `POST {base}/chat/completions` (base = `http://localhost:20128/v1`). Auth: `Authorization: Bearer $NINE_ROUTER_API_KEY` (matches `src/lib/ai/9router.ts`'s use of the env key). Requests sent as `curl`/Python `urllib` with `Content-Type: application/json`.
- **Payload shape (OpenAI-compatible):**
  - Streaming: `{"model", "messages":[...], "stream":true, "max_tokens":≤200, "temperature":0}`
  - Markdown: same, `stream` omitted, prompt asks for a markdown table.
  - Tools: `"tools":[{"type":"function","function":{"name":"get_time","description":"...","parameters":{"type":"object","properties":{}}}}]`
  - Structured: `"response_format":{"type":"json_schema","json_schema":{"name":"answer","strict":true,"schema":{"type":"object","properties":{"answer":{"type":"string"}},"required":["answer"],"additionalProperties":false}}}`
  - JSON fallback (only if json_schema errors): `"response_format":{"type":"json_object"}`
- **Sample selection:** 6 models chosen across distinct upstream vendors (OpenAI, Anthropic, Google, xAI, DeepSeek, Tencent). Candidate screening used `GET /v1/models` + cheap smoke requests; unavailable provider routes (503/410) were excluded and classified separately.
- **Budget:** every inference request used `max_tokens <= 200`, `temperature = 0`. Total requests issued against the gateway during this probe (including candidate smoke screening, retries after a file-save truncation, and a JSON-fallback readiness check) ≈ **87**. Of these, ~25 were the effective evidence probes (6 models × 4 capabilities [+ markdown/structured re-probes at 200 tokens for two models]). No rate-limit (429), quota, or credential errors were encountered; all probes returned HTTP 200 except the route-level 503/410 failures noted above.
- **Parsing:** gateway responses may carry a trailing `data: [DONE]` marker; each response was parsed from its first JSON object.

---

## Files

- `docs/model-capability-probe.md` (this file)
- `docs/model-capability-probe.json` (same rows, structured)
