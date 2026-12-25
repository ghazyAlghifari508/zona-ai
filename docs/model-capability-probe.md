# ZonaLLM Enabled-Registry Model Capability Probe — Evidence Report

Data collection only. No application source modified; nothing committed.

- **Probe date:** 2026-12-25
- **Gateway (9Router):** `http://localhost:20128/v1` (`NINE_ROUTER_BASE_URL`; auth `NINE_ROUTER_API_KEY`)
- **Source of truth:** local Postgres `model_catalog` table via `bun src/lib/db/catalog-cli.ts export` (44 rows total; 18 `active`, 24 `retired`, 2 `inactive`)
- **Gateway reachable:** yes (`GET /v1/models` → 200; 1482 gateway models)
- **Enabled models probed:** 18 (all active registry rows; within the 24 cap)

---

## Primary matrix — ZonaLLM enabled registry

Status legend: **VERIFIED** = inference succeeded on the probe; **PARTIALLY VERIFIED** = some capabilities confirmed, others blocked/truncated; **NOT VERIFIED** = capability not confirmable within budget/evidence; **FAILED** = probe did not complete (classified failure, never "unsupported").

| Model identifier | Provider | Free/Premium | Gateway tools flag | Streaming | Markdown | Tool calling | Structured output | Limitations | Evidence (status/excerpt) | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| `cx/gpt-6-luna` | OpenAI | Premium | false | Yes | Yes | Yes | Yes | None | stream 200 `1, 2, 3`; md 200 table; tools 200 `get_time` args `{}`; json_schema 200 `{"answer":"forty-two"}` | VERIFIED |
| `cx/gpt-6.1-sol` | OpenAI | Premium | false | Yes | Yes | Yes | Yes | None | stream 200 `1, 2, 3`; md 200 table; tools 200 `get_time` args `{}`; json_schema 200 `{"answer":"forty-two"}` | VERIFIED |
| `cx/gpt-6.1-terra` | OpenAI | Premium | false | Yes | Yes | Yes | Yes | None | stream 200 `1, 2, 3`; md 200 table; tools 200 `get_time` args `{}`; json_schema 200 `{"answer":"forty-two"}` | VERIFIED |
| `cx/gpt-6.2-sol` | OpenAI | Premium | false | Yes | Yes | Yes | Yes | None | stream 200 `1\n2\n3`; md 200 table; tools 200 `get_time` args `{}`; json_schema 200 `{"answer":"forty-two"}` | VERIFIED |
| `gcli/grok-4.7` | xAI | Free | false | Yes | Yes | Yes | Yes | None | stream 200 `1\n2\n3`; md 200 table; tools 200 `get_time` args `{}`; json_schema 200 `{"answer":"forty-two"}` | VERIFIED |
| `gh/gpt-4.1` | OpenAI | Free | true | Yes | Yes | Yes | Yes | None | stream 200 `1 \n2 \n3`; md 200 table; tools 200 `get_time` args `{}`; json_schema 200 `{"answer":"forty-two"}` | VERIFIED |
| `gh/gpt-4o` | OpenAI | Free | true | Yes | Yes | Yes | Yes | None | stream 200 `1, 2, 3`; md 200 table; tools 200 `get_time` args `{}`; json_schema 200 `{"answer":"forty-two"}` | VERIFIED |
| `zro-prod/zro/deepseek-v4.1-flash` | DeepSeek | Free | false | Yes | Yes | Yes | Yes | None | stream 200 `1, 2, 3`; md 200 table; tools 200 `get_time` args `{}`; json_schema 200 `{"answer":"forty-two"}` | VERIFIED |
| `ic-prod/mercury-3` | Inception Labs | Premium | false | Partial | Yes | Yes | Yes | Streaming SSE chunks delivered but no content delta in sampled window; structured returned `finish=length` but content was valid JSON | stream 200 (empty delta); md 200 table; tools 200 `get_time` args `{}`; json_schema 200 `{"answer":"forty-two"}` finish=length | PARTIALLY VERIFIED |
| `nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | NVIDIA | Premium | true | Partial | Yes | Yes | Yes | Streaming chunks delivered but no visible content delta (reasoning); structured `finish=length` but content valid JSON | stream 200 (49 chunks, empty delta); md 200 table; tools 200 `get_time` args `{}`; json_schema 200 `{"answer":"forty-two"}` finish=length | PARTIALLY VERIFIED |
| `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b` | NVIDIA | Free | true | Partial | Partial | Yes | No | Reasoning consumes token budget: streaming delta empty; markdown truncates (`finish=length`); structured returns thinking dump then truncates (`finish=length`), not clean JSON | stream 200 (empty delta); md 200 `finish=length` w/ table; tools 200 `get_time`; json_schema 200 `finish=length` content=thinking text | PARTIALLY VERIFIED |
| `ag/gemini-3.8-flash-high` | Google | Premium | true | — | — | — | — | MISSING_CREDENTIAL: 404 `No active credentials for provider: antigravity` on every probe (incl. JSON fallback) | 404 model_not_found ×5 | FAILED |
| `auto` | Zona (router) | Adaptive | true | — | — | — | — | Virtual router model; 404 `No active credentials for provider: openai` at gateway (not an inference target by itself) | 404 model_not_found ×5 | FAILED |
| `cc/claude-opus-5-5` | Anthropic | Premium | false | — | — | — | — | MISSING_CREDENTIAL: 503 wrapping inner `[401] OAuth access token authentication_error` (all probes) | 503 inner 401 ×5 | FAILED |
| `cc/claude-sonnet-5-5` | Anthropic | Premium | false | — | — | — | — | MISSING_CREDENTIAL: 503 wrapping inner `[401] OAuth access token authentication_error` (all probes) | 503 inner 401 ×5 | FAILED |
| `cor-prod/deepseek-v4-1-flash-1017` | DeepSeek | Premium | false | — | — | — | — | Provider-disabled: 400 `DeepSeek V4.1 Flash 1017 ... is turned off on the Coarena Model API rig` | 400 ×5 | FAILED |
| `nvidia/minimaxai/minimax-m3.1-flash` | MiniMax | Premium | false | — | — | — | — | PROVIDER_OUTAGE: client timeout (no timely gateway response) on all probes | TimeoutError ×4 | FAILED |
| `tokenharbor/mimo-v2.6-flash:free` | Xiaomi | Free | false | — | — | — | — | QUOTA: 503 wrapping inner `[429] Free allowance isn't available for this account` | 503 inner 429 ×5 | FAILED |

### Summary counts

- Enabled models probed: **18**
- Fully VERIFIED: **8**
- PARTIALLY VERIFIED: **3**
- FAILED (classified): **7** — 3× MISSING_CREDENTIAL (Claude ×2, Gemini), 1× virtual router credential (`auto`), 1× provider-disabled (DeepSeek 1017), 1× QUOTA (Mimo free), 1× PROVIDER_OUTAGE/timeout (MiniMax)
- JSON-mode fallback: exercised for `ag/gemini-3.8-flash-high`, `auto`, `cc/claude-opus-5-5`, `cc/claude-sonnet-5-5`, `cor-prod/deepseek-v4-1-flash-1017`, `tokenharbor/mimo-v2.6-flash:free` (all re-returned the same failure; never needed for working models)

---

## Secondary section — Original 6-vendor cross-gateway sample

Kept from the earlier evidence pass (all HTTP 200; representative distinct underlying vendors, not registry-anchored).

| Model identifier | Provider | Streaming | Markdown | Tool calling | Structured output | Limitations | Evidence | Status |
|---|---|---|---|---|---|---|---|---|
| `openrouter/openai/gpt-6.2-sol` | OpenAI | Yes | Yes | Yes | Yes | None | 200: stream deltas `1, 2, 3.`; md table; tools `get_time` args `{}`; json_schema `{"answer":"forty-two"}` | VERIFIED |
| `openrouter/anthropic/claude-opus-5.6` | Anthropic | Yes | Yes | Yes | Yes | None | 200: stream deltas `1, 2, 3`; md table; tools `get_time` args `{}`; json_schema `{"answer":"forty-two"}` | VERIFIED |
| `openrouter/google/gemini-4-carbon` | Google | Partial | Yes* | Yes | Yes | Reasoning/token overhead: empty at `max_tokens=120`, succeeds at 200 | 200: at 200 md table + json_schema `{"answer":"forty-two"}`; tools `get_time` args `{}` | PARTIALLY VERIFIED |
| `gcli/grok-4.7` | xAI | Yes | Yes | Yes | Yes | None | 200: stream deltas `1\n2\n3`; md table; tools `get_time` args `{}`; json_schema `{"answer":"forty-two"}` | VERIFIED |
| `openrouter/deepseek/deepseek-chat` | DeepSeek | Yes | Yes | Yes | Yes | None | 200: stream deltas `1 \n2 \n3`; md table; tools `get_time` args `{}`; json_schema `{"answer":"forty-two"}` | VERIFIED |
| `openrouter/tencent/hy4.1-flash` | Tencent | Partial | No | Yes | Yes | Text truncates to empty under 200-token budget (`finish=length`), even with thinking disabled | 200: md empty length; tools `get_time` args `{}`; json_schema `{"answer":"forty-two"}` | PARTIALLY VERIFIED |

`*` Gemini markdown/structured verified at `max_tokens=200` only.

---

## Gateway metadata (from `GET {base}/v1/models`)

- HTTP 200, `{"object":"list","data":[...]}`.
- **Total models listed:** 1482 across **27 `owned_by` groups** (openrouter, nous, tokenharbor, cf, nvidia, cbai, …).
- Per-model capability metadata: `capabilities.{vision,pdf,audioInput,videoInput,imageOutput,audioOutput,search,tools,reasoning,thinkingFormat,thinkingCanDisable,thinkingRange,thinkingEffortSupported,contextWindow,maxOutput}` + top-level `context_length`, `max_completion_tokens`.
- **No** explicit `structured_output` capability flag is exposed; structured output verified behaviorally.

---

## Method

- **Endpoint:** `POST {base}/chat/completions` (`base=http://localhost:20128/v1`), `Authorization: Bearer $NINE_ROUTER_API_KEY`, `Content-Type: application/json`.
- **Payload shape (OpenAI-compatible):**
  - Streaming: `{"messages":[...],"stream":true,"max_tokens":≤200,"temperature":0}`
  - Markdown: same, no `stream`; prompt asks for a markdown table.
  - Tools: `"tools":[{"type":"function","function":{"name":"get_time","description":"...","parameters":{"type":"object","properties":{}}}}]`
  - Structured: `"response_format":{"type":"json_schema","json_schema":{"name":"answer","strict":true,"schema":{"type":"object","properties":{"answer":{"type":"string"}},"required":["answer"],"additionalProperties":false}}}`
  - JSON fallback: `"response_format":{"type":"json_object"}` — only attempted when json_schema probe failed.
- **Source of truth:** `bun src/lib/db/catalog-cli.ts export` → 44 rows; active rows (`status="active"`) = 18. Probe used each active row's `routerModelId`.
- **Budget:** every inference request `max_tokens<=200`, `temperature=0`, `sleep≈0.8s` between calls. **Requests issued this task:** 4 candidate smoke + 78 battery (18 models × 4 probes; 6 models where the structured probe failed also ran a JSON fallback → +6) = **≈82**. No gateway-facing 429 rate-limit encountered.
- **Classification rules:** 401/403 → MISSING_CREDENTIAL; 429 → RATE_LIMIT, but inner 429 w/ "Free allowance isn't available" → QUOTA; 502/503/504 → PROVIDER_OUTAGE (incl. 503 wrapping inner 401 → MISSING_CREDENTIAL); 410 → DEPRECATED; `finish_reason=length` with empty content at budget → TRUNCATED; 400 "turned off" → provider-disabled (PROVIDER_OUTAGE class). Never labeled UNSUPPORTED.

---

## Implications for Generative UI

Based only on the probe evidence:

- **Native-tools strategy (safe):** all working models returned native `tool_calls` (`get_time`, args `{}` valid JSON) on HTTP 200 — `cx/gpt-6-luna`, `cx/gpt-6.1-sol`, `cx/gpt-6.1-terra`, `cx/gpt-6.2-sol`, `gcli/grok-4.7`, `gh/gpt-4.1`, `gh/gpt-4o`, `zro-prod/zro/deepseek-v4.1-flash`, `ic-prod/mercury-3`, both NVIDIA nemotrons. Note the gateway `capabilities.tools` flag is **not** a reliable predictor (many working models have the flag `false`).
- **Structured-text strategy (json_schema):** confirmed for all working models (8 VERIFIED + mercury-3, nemotron-nano). Nemotron-3.5-lightning did **not** produce clean structured JSON under the budget (truncated to a thinking dump) → keep it on free-form / plain text.
- **Plain-Markdown-only:** `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b` (truncates markdown, no clean structured) → render as plain text/Markdown without assuming table or schema compliance. Gemini/Tencent-style reasoning-heavy models may need a higher token budget before markdown/structured output appears.
- **Non-usable today:** `ag/gemini-3.8-flash-high`, `auto`, `cc/claude-opus-5-5`, `cc/claude-sonnet-5-5`, `cor-prod/deepseek-v4-1-flash-1017`, `nvidia/minimaxai/minimax-m3.1-flash`, `tokenharbor/mimo-v2.6-flash:free` returned MISSING_CREDENTIAL / QUOTA / provider-disabled / timeout. The UI should surface these explicitly rather than attempt generation, until credentials/allowances are provisioned.

---

## Files

- `docs/model-capability-probe.md` (this file)
- `docs/model-capability-probe.json` (same rows, structured)
