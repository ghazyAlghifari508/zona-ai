# P1 - Model Integration & Evaluation Report

**Date**: 2026-12-21
**Suite**: `zona-p1-v1` (manifest `82d9aa8a30cbccb5d2fb27df692fc01c336900a14fce7a807e62f61de04bd5c5`)
**Evidence**: `p1-eval-v1:ae60a750a4d9283253684387173be01560ba5295d5a83b0eb19e182984370500`
**Decision**: **PARTIAL** - three models evaluated and integrated, SubQ blocked by an upstream provider balance.

## A. Integration status

| Model | Exact routing identifier | Gateway availability | Integration | Official logo source | Verified capabilities |
|---|---|---|---|---|---|
| Nemotron 3.5 Lightning 30B A3B | `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b` | Available. Not present in `/v1/models`; the exact route answers and serves `nvidia/nemotron-3.5-lightning-30b-a3b`. | Active, Standard, 6 credits | [nvidia.com logo & brand guidelines](https://www.nvidia.com/en-us/about-nvidia/legal-info/logo-brand-usage/) (official symbol path) | Text, streaming, reasoning, tool calling, structured output. Vision not verified. Context 128k advertised, 6,321 tokens verified. Max output 64k. |
| Nemotron 3 Nano Omni 30B A3B Reasoning | `nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | Available. Not in `/v1/models`; serves `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`. | Active, Premium, 15 credits | [nvidia.com logo & brand guidelines](https://www.nvidia.com/en-us/about-nvidia/legal-info/logo-brand-usage/) | Text, streaming, reasoning, tool calling, structured output. Vision not verified. Context 128k advertised, 6,321 tokens verified. Max output 64k. |
| Laguna XS 2.1 | `nvidia/poolside/laguna-xs-2.1` | Available. Listed and serves `poolside/laguna-xs-2.1`. | Inactive, Unpublished, 3 credits recorded | [poolside.ai](https://poolside.ai) favicon mark | Text, streaming, tool calling, structured output. No reasoning observed. Vision not verified. Context 200k advertised, 7,344 tokens verified. Max output 32k. |
| SubQ Savant 1.4 | `subq-prod/subq-savant-1.4` | Unavailable: HTTP 503 from upstream `402 insufficient_credits`. | Inactive, Unpublished, 0 credits | [subq.ai](https://subq.ai) brand symbol (`/site/brand/symbol-color.svg`) | Unverified. The route fails before inference. Context 200k advertised, 0 verified. Max output 64k. |

Notes:

- No unavailable model was silently replaced. The two Nemotron identifiers are routable exactly as specified; only the gateway listing omits them, and their served model id differs by one provider prefix.
- Image requests to all three available routes are answered by `mimo-v2.6-flash-free`, not by the requested model. Vision is therefore **not advertised** for any of them, even though the gateway metadata for the Nano route claims `vision: true`.
- SubQ was retried across several windows (retry-after grew from seconds to five minutes) and never left the 402 state. Its provider connection has no balance.

## B. Intelligence evaluation

Method: 18 tasks (coding 5, reasoning 4, instruction 3, factual 3, Indonesian 3), identical prompts and neutral system instruction for every route, no temperature sent, `max_tokens` 4096, 180s timeout, retries 1, concurrency 2. Answers are scored as exact JSON atoms (reusing the P3 `scoreAnswer` tolerance: numbers ±0.00001, trimmed exact strings, exact key sets) or against explicit rubrics (format pattern plus required tokens). A route's answer only scores when the served model is consistent with the requested route after canonicalization. Weighted score uses the P1 weights (25/20/15/15/10/10/5) and the existing 65/85 credit thresholds.

| Route | Tasks | Coding | Reason | Instr | Fact | Indo | Speed | Tok-eff | Weighted | Median latency | Completion tokens |
|---|---|---|---|---|---|---|---|---|---|---|---:|---:|
| Nemotron 3.5 Lightning | 18/18 | 80.0 | 25.0 | 100.0 | 100.0 | 100.0 | 82 | 1 | **73.25** | 7,964 ms | 12,421 |
| Nemotron 3 Nano Omni | 18/18 | 100.0 | 87.5 | 100.0 | 100.0 | 100.0 | 100 | 3 | **92.65** | 2,534 ms | 3,800 |
| Laguna XS 2.1 | 18/18 | 53.3 | 25.0 | 100.0 | 33.3 | 100.0 | 67 | 41 | **57.08** | 11,936 ms | 194 |
| SubQ Savant 1.4 | 0/18 | - | - | - | - | - | - | - | - | - | - |
| GPT 6.2 Sol (premium baseline) | 18/18 | 100.0 | 100.0 | 66.7 | 100.0 | 100.0 | 100 | 40 | **92.00** | 1,650 ms | 317 |
| Mercury 3 (premium baseline) | 17/18 | 100.0 | 100.0 | 100.0 | 66.7 | 100.0 | 100 | 100 | incomplete | 635 ms | 128 |
| GPT 4.1 (standard baseline) | 18/18 | 80.0 | 50.0 | 100.0 | 100.0 | 100.0 | 100 | 62 | **83.10** | 1,211 ms | 181 |
| Grok 4.7 (standard baseline) | 18/18 | 60.0 | 50.0 | 100.0 | 66.7 | 100.0 | 47 | 0 | **64.70** | 17,193 ms | 29,914 |

Representative results:

- **Nemotron 3.5 Lightning**: correct on four of five coding tasks (the miss returned `{"mechanism": "narrowing"}` where the prompt required the JSON string `"narrowing"`); reasoning values were often right but in the wrong shape (`{"makespan": 6, "slack_of_C": 1}` instead of `[6, 1]`, `{"time_to_fill": 18}` instead of `18`, `{"truth-teller": "Q"}` instead of `"Q"`). It is a heavy reasoner: 12,421 completion tokens for 18 short tasks.
- **Nemotron 3 Nano Omni**: 18/18 answered, only a scheduling slack error (`[6, 2]` instead of `[6, 1]`). Best overall quality of the four.
- **Laguna XS 2.1**: answered all tasks but missed coding shape questions, claimed SQL injection in a parameterized query, answered 20 for the SI base unit count, and needed 4.67 hours for the fill-and-leak problem (expected 18). It is slow (11.9s median) while emitting very few tokens.
- **GPT 6.2 Sol**: perfect on coding/reasoning/factual; its only instruction miss was wrapping a required three-line answer in a JSON string with escaped newlines.
- **Mercury 3**: fastest and most token-efficient, with all category scores at 100 except one factual case; one gateway transport failure prevented a complete score. It is a strong premium reference.
- **Grok 4.7**: correct answers but 29,914 completion tokens and a 17.2s median. Its token-efficiency score is 0.
- **SubQ Savant 1.4**: every attempt failed with upstream 402. No answer was fabricated and no substitute route was used.

Measured gateway cost for the evaluation window (9Router usage history, app key only): Nemotron Lightning $0.00, Nemotron Nano Omni $0.00, Laguna $0.00, GPT 6.2 Sol $0.005664, GPT 4.1 $0.004793, Grok 4.7 $0.061625, Mercury 3 $0.00. Zero upstream cost today is not evidence of permanent free access.

## C. Final model classification

| Model | Intelligence score | Primary strengths | Primary weaknesses | Provider reliability | Final tier | Credit consumption | Classification rationale |
|---|---:|---|---|---|---|---|---|
| Nemotron 3.5 Lightning 30B A3B | 73.25 | Coding 80, instruction 100, factual 100, Indonesian 100 | Reasoning 25 (mostly output-shape failures), slow (8.0s), token-heavy | High: 18/18 calls succeeded | **Standard** | 6 (bars 3, balanced) | Beats the standard baseline (GPT 4.1, 83.1) only partially and sits far below premium references; useful general model, not premium-differentiating. |
| Nemotron 3 Nano Omni 30B A3B Reasoning | 92.65 | Coding 100, reasoning 87.5, instruction/factual/Indonesian 100, fast (2.5s) | Vision unverified; higher token use than top baselines | High: 18/18 calls succeeded | **Premium** | 15 (bars 4, premium) | Competitive with GPT 6.2 Sol (92.0) and Mercury 3 on quality, with complete coverage and reliable access. |
| Laguna XS 2.1 | 57.08 | Instruction 100, Indonesian 100 | Coding 53.3, reasoning 25, factual 33.3, slowest (11.9s) | High: 18/18 calls succeeded | **Unpublished** | 3 recorded, inactive (bars 2, economy) | Below the 65 threshold and below every baseline; kept in the catalog disabled with its measured price for admin review. |
| SubQ Savant 1.4 | - | - | - | Unavailable: upstream 402 | **Unpublished** | 0 (adaptive, inactive) | No inference could be performed. Cannot be classified or activated until the provider balance is restored and it is evaluated. |

Calibration context: premium baselines measured 92.0 (GPT 6.2 Sol) and a partial ~95 profile (Mercury 3); the standard baseline measured 83.1 (GPT 4.1). Grok 4.7 measured 64.7, just below the 65 threshold, showing the boundary is tight for mid-tier models. No threshold or tariff was changed.

## D. Implementation summary

New modules:

- `src/lib/models/p1-suite.ts` - `zona-p1-v1` task suite, rubric/exact scoring, per-model summary, cross-model speed and token-efficiency ranking, tier suggestion.
- `src/lib/models/p1-capabilities.ts` - bounded capability probes (text, streaming + TTFT, reasoning, tools, structured output, vision attribution, context needle) and advertised-limit discovery.
- `src/lib/models/p1-evidence.ts` - target manifest (display name, developer, aliases), report contract (`p1ReportSchema`) and route result mapping.
- `src/lib/models/p1-integration.ts` - pure plan from report to catalog row, settings and rationale.
- `src/server/core/p1-benchmark.ts` - checkpointed runner (`manifest.json`, append-only `attempts.jsonl`, `report.json`, `report.md`, `capabilities.json`) with reservations, caps, retries, resume and provider gaps.
- `src/server/core/p1-catalog.ts` - audited, idempotent catalog application CLI (`--report`, optional `--capabilities`, `--apply`).

Changed UI:

- `src/components/ui/ProviderIcons.tsx` - developer-first brand resolution (`resolveBrandKey`) and NVIDIA, Poolside, SubQ marks.
- `ModelSelector`, `MessageList`, `ModelColumn`, `Sidebar`, `admin/models` - pass `vendor` alongside `provider`; NVIDIA/Poolside/SubQ added to vendor ordering.

Assets:

- `public/assets/nvidia.svg` - official NVIDIA symbol path extracted from nvidia.com's own inline brand SVG.
- `public/assets/poolside.svg` - official Poolside mark from poolside.ai `favicon.svg`.
- `public/assets/subq.svg` - official Subquadratic symbol from subq.ai `/site/brand/symbol-color.svg`.

Data:

- `src/lib/db/model-catalog.bootstrap.json` - four rows merged surgically; unrelated catalog state left untouched.
- Live catalog: 4 rows created in `model_catalog` / `model_settings` with audit entries attributed to the admin account, `evaluationSuiteVersion = zona-p1-v1`, `provenance = zona-p1-benchmark`, and `evidenceRef = p1-eval-v1:ae60a750...`. A second `--apply` run skipped all four (idempotent).

Architectural decisions:

- The frozen P3 suite (`zona-p3-v1`) and its thresholds were not modified. P1 needs Indonesian, speed and token-efficiency categories, so it runs its own versioned suite while reusing the P3 gateway client and answer scoring.
- The P3 publish gate requires complete vision evidence. These routes cannot produce it because 9Router serves image requests with a different model. Rather than weakening the gate, P1 integrates through a typed, audited catalog CLI that writes the same catalog schema and audit trail.
- Speed uses an absolute scale (3s = 100, 30s = 0) instead of a ratio to the fastest model, so the score does not change when the comparison set changes.
- Branding resolves the model developer before the inference provider, because NVIDIA is both the Nemotron developer and the gateway provider for Poolside's Laguna.
- The SubQ route is recorded as inactive with an explicit provider reason instead of being omitted from the catalog, so admin and history stay coherent.

Validation: `bun x tsc --noEmit` clean; `bun x biome check` clean for every changed file (the pre-existing `app.css` `!important` findings are untouched); 59 focused unit tests passed across P1 and affected UI suites; public catalog DTO verified to expose the two active models and hide the two inactive ones from chat selection.

Atomic commits: `45a2e6b` (P1 suite and runner), `4b9b4c9` (branding), `fba001d` (runner, probe and evidence hardening), `da42092` (catalog integration), plus the commit carrying this report.

## E. P2 handoff

Premium model inventory after P1:

| Route | Display name | Vendor | Bars | Credits | Context | Max output | Capabilities |
|---|---|---|---:|---:|---:|---:|---|
| `nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | Nemotron 3 Nano Omni 30B A3B Reasoning | NVIDIA | 4 | 15 | 128,000 | 64,000 | text, tools, reasoning, structured output; vision not verified |
| `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b` | Nemotron 3.5 Lightning 30B A3B | NVIDIA | 3 | 6 | 128,000 | 64,000 | text, tools, reasoning, structured output; vision not verified |

Unpublished inventory: `nvidia/poolside/laguna-xs-2.1` (verified evidence, inactive, 3 credits, reason "Skor P1 57.08 di bawah ambang 65") and `subq-prod/subq-savant-1.4` (inconclusive, inactive, 0 credits, reason "Provider upstream tidak tersedia: saldo kredit habis (402)").

Logo asset paths and brand keys: `public/assets/nvidia.svg` (`nvidia`), `public/assets/poolside.svg` (`poolside`), `public/assets/subq.svg` (`subq`). The brand key comes from `vendor` first; `provider` is the fallback.

Credit-system findings for the pricing redesign:

- `CREDIT_COST_BY_BARS` (3/6/15 for bars 2/3/4) remains the single source of truth; P1 changed no tariff or package allocation.
- Provider cost is not proportional to credit price. Grok 4.7 charges 6 credits but cost $0.0616 in this run, about 10x GPT 6.2 Sol at 15 credits ($0.0057). Mercury 3 and the three NVIDIA routes cost $0.00.
- The NVIDIA upstream is free today. The spec requires that this not be assumed permanent, so credits were derived from capability bars, not from current cost.
- SubQ is a paid upstream with an exhausted balance; it must not be enabled until the balance is restored and an evaluation is published.
- Tiers are derived from the 65/85 thresholds; two new models landed at 73.25 and 92.65, so neither is near a boundary.

## F. Remaining limitations

- **SubQ Savant 1.4 is unavailable** (upstream 402 insufficient credits). No intelligence, capability, latency or cost data exists for it. It stays unpublished until the provider balance is restored and it is evaluated.
- **Vision is unverified for all four routes.** The gateway silently served image requests with `mimo-v2.6-flash-free`, so no route is credited with vision even where metadata claims it.
- **Context windows are only partially verified** (6,321 tokens for both Nemotron routes, 7,344 for Laguna) against advertised 128k/128k/200k. Advertised limits are recorded as provider claims, not proof.
- **Mercury 3's baseline is incomplete** (17/18) because one factual request failed four times at the gateway transport layer.
- **Indonesian tasks saturated**: all models scored 100, so the category did not discriminate. It contributes equally to every model and did not change any tier.
- **Nemotron 3.5 Lightning's reasoning score** mixes genuine reasoning with strict output-shape non-compliance. Its correct values in wrong JSON shapes were scored zero, consistent with the suite rubric.
- **Reasoning capability** is inferred from reasoning-token overhead and gateway metadata, not from a stable `reasoning_content` field; the probe observes it only intermittently.
- **No time-to-first-token** is recorded in the main run; the capability probe measured 13 ms (Lightning), 7 ms (Nano) and 629 ms (Laguna) to the first SSE frame.
- **No upstream cost** is shown for the three available NVIDIA models because the gateway reports $0.00; this may be a plan artifact.
- Exact routes for the two Nemotron models are not listed by `/v1/models`, so their discovery depends on the route being supplied explicitly.
- No automated browser QA was performed, per the P1 scope. UI verification relies on the affected unit suites and the catalog DTO.
