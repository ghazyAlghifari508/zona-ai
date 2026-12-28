# E1 - Model Catalog Integration, Capability Evaluation & Premium Classification

**Date**: 2026-12-28
**Suite**: `zona-e1-v1` (objective `zona-e1-v2`, manifest `249df8866e341ec4f279f9dbaa64ebc9574d99fd764d3f56218290def19e96ac`; vision `zona-e1-vision-v1`; Generative UI `zona-e1-genui-v1`)
**Evidence**: `e1-eval-v1:af41c8c700854d3e6a51e56933a8c1d9618557c23184f7e17763a8b29996480f` (closed primary journals) plus `e1-genui-recheck-v1:962d6aad0268370ebeac47798536c6ae91ad00e632fe30c319b942bea3d76ac0` (supplementary Generative UI recheck)
**Decision**: **COMPLETE** - six requested identifiers resolved: five new rows (four enabled, one deliberately disabled) plus one existing Premium row re-evaluated; capabilities, vision, intelligence, Generative UI, and classification verified against real inference; one legacy route disabled on provider timeout and four discontinued routes retired.

## 1. Phase status

E1 is COMPLETE. Every section below is backed by either source inspection, a unit/integration check, or a recorded real-inference journal. No unresolved requirement blocks E2. The only blockers recorded are external: the MiniMax M3.1 Flash provider does not answer inside the verification budget, and the OpenUncensored variant is excluded by policy rather than by technical failure.

## 2. Existing model architecture

Findings that shaped this phase (verified against the source, not against earlier reports):

- Source of truth is the database: `model_catalog` + `model_settings`, loaded by `src/server/core/model-catalog.ts` (`getPublicCatalog`, `getEligibleModel`, `findHistoricalModelLabel`) and seeded from `src/lib/db/model-catalog.bootstrap.json` through `src/lib/models/catalog-bootstrap.ts`. `src/lib/models/registry.ts` is legacy static data used only to build the original seed (`src/lib/models/legacy-seed.ts`), never to resolve a chat route.
- Inference resolution lives in `src/server/core/inference-model.ts`. It reads the catalog row, rejects retired/inactive/unknown ids, and enforces vision at the boundary (`entry?.visionStatus !== 'supported'`).
- Entitlements and credits come from the catalog row (`creditTier`, `creditCostMin`, `creditCostMax`) through `src/lib/pricing/entitlement.ts`. Prices were not touched in E1.
- Generative UI capability is decided by `src/lib/generative-ui/capability.ts` from catalog capabilities plus a small evidence override set; the tool envelope and both schemas live in `src/lib/generative-ui/`.
- Model selector, Compare Mode, conversation history, and admin surfaces all consume the same DTOs (`src/components/chat/useModelCatalog.ts`, `src/server/core/models.ts`), so a single catalog change propagates everywhere. No parallel registry or inference pipeline was introduced.

## 3. Requested model integration results

All six identifiers were probed against the configured gateway (`http://localhost:20128/v1`). Availability below is real preflight evidence, not metadata.

| Requested route | Listed in `/v1/models` | Preflight | Served model | Integration |
|---|---|---|---|---|
| `tokenrouter/deepseek/deepseek-v4.1-flash-1214-free` | yes | 200 in 4,391 ms | `deepseek-v4.1-flash-1214` | Active, Premium, 15 credits |
| `ag/gemini-helium-high` | yes | 200 in 2,928 ms | `gemini-4-helium` | Active, Premium, 15 credits |
| `ag/gemini-4-hydrogen-high` | yes | 200 in 1,857 ms | `gemini-4-hydrogen` | Active, Premium, 15 credits |
| `wus-prod/alibaba/qwen3.8-flash:free` | yes | 200 in 992 ms | `alibaba/qwen3.8-flash:free` | Active, Standard, 6 credits, text only |
| `cor-prod/deepseek-v4-1-flash-1017` | yes | 200 in 716 ms | `deepseek-v4-1-flash-1017` | Already active; evidence refreshed |
| `infer-prod/qwen/qwen4-35b-a3b-uncensored` | yes | 200 in 52,744 ms | `qwen/qwen4-35b-a3b-uncensored` | Inactive, unpublished, 0 credits |

The duplicated TokenRouter DeepSeek id from the original request was registered once. `cor-prod/deepseek-v4-1-flash-1017` already existed as an active Premium row with unverified vision and a placeholder score, so it was re-evaluated rather than duplicated. For databases that already hold a catalog, migration `0029_e1_model_catalog.sql` writes the rows, settings, capabilities, and audit fields. Fresh databases seed the same routes, statuses, capabilities, and credit values from `model-catalog.bootstrap.json`; the bootstrap format deliberately omits internal audit columns (`evidenceRef`, `evaluationNotes`, `visionEvidence`, `disabledReason`), so on a fresh install those audit columns stay null while every user-visible field matches.

## 4. Verified identities and display names

| Route | Display name | Developer | Identity evidence |
|---|---|---|---|
| `tokenrouter/deepseek/deepseek-v4.1-flash-1214-free` | DeepSeek V4.1 Flash 1214 | DeepSeek | Gateway provenance `deepseek/deepseek-v4.1-flash-1214-free`; served alias `deepseek-v4.1-flash-1214`; matches [DeepSeek API docs, 2026-12-14 release](https://api-docs.deepseek.com/news/news261214) and `deepseek-ai/DeepSeek-V4.1-Flash-1214`. |
| `ag/gemini-helium-high` | Gemini Helium High | Google | [Gemini Helium model card](https://deepmind.google/models/model-cards/gemini-helium/) (published 2026-12-18); served alias `gemini-4-helium`; adapter is Antigravity. |
| `ag/gemini-4-hydrogen-high` | Gemini 4 Hydrogen High | Google | [Gemini 4 Hydrogen model card](https://deepmind.google/models/model-cards/gemini-4-hydrogen/); served alias `gemini-4-hydrogen`; Helium's card names Hydrogen as its base. |
| `wus-prod/alibaba/qwen3.8-flash:free` | Qwen 3.8 Flash | Alibaba | [Alibaba Cloud Model Studio `qwen3.8-flash`](https://www.alibabacloud.com/help/en/model-studio/qwen3-8-flash); served id mirrors the route. |
| `cor-prod/deepseek-v4-1-flash-1017` | DeepSeek V4.1 Flash 1017 | DeepSeek | Existing catalog identity; served id `deepseek-v4-1-flash-1017`; predecessor release of the 1214 build. |
| `infer-prod/qwen/qwen4-35b-a3b-uncensored` | Qwen 4 35B A3B Uncensored | OpenUncensored | [OpenUncensored/Qwen4-35B-A3B-Uncensored](https://huggingface.co/OpenUncensored/Qwen4-35B-A3B-Uncensored) plus the [publisher's release post](https://huggingface.co/blog/OpenUncensored/qwen4-35b-a3b-uncensored). Not an Alibaba release, so the vendor is `OpenUncensored`, not `Alibaba`. |

No raw routing identifier is shown to users. Aliases cover search ("1214", "helium", "hydrogen", "uncensored", "OpenUncensored") while `routerModelId` keeps the exact route. Retired models keep their catalog display names, so old conversations still render ("Mercury 3", "Nemotron 3.5 Lightning", "Gemini 3.8 Flash (High)").

## 5. Official logo assets and sources

The selector resolves icons from `provider`/`vendor` in `src/components/ui/ProviderIcons.tsx`. The three developer identities involved already had local assets in the repository; nothing new is fetched at runtime and no placeholder is used.

| Developer | Asset | Source | Fidelity |
|---|---|---|---|
| DeepSeek | `DEEPSEEK_LOGO_PATH` (inline SVG, `#4D6BFE`) | Simple Icons DeepSeek path; cross-checked against the whale mark on `https://www.deepseek.com/favicon.ico` | Silhouette IoU 0.96 vs the live DeepSeek favicon; the official blue sampled `#4D6BFE` |
| Google Gemini | `public/assets/google-gemini.svg` (four-colour sparkle) | Local asset, compared with the live four-colour Gemini app icon `gemini_sparkle_4g_512_lt_*.png` from `gemini.google.com` | IoU 0.99 against the current four-colour app icon; the asset is the brand gradient sparkle, not a generic decoration |
| Qwen / Alibaba | `public/assets/qwen.svg` | Local SVG, compared with the official Qwen 3 wordmark icon published at `qianwen-res.oss-accelerate-overseas.aliyuncs.com/logo_qwen3.png` (linked by `QwenLM/Qwen3`) | IoU 0.92; fill corrected to the sampled official purple `#632DE4` |

Measurement method: colour-mask silhouettes trimmed to the glyph, resized to 140x140, intersection-over-union. Artifacts are in the gitignored `test-results/e1/logo-provenance.json`. The OpenUncensored row is inactive, so it does not require a public icon; it renders the neutral microchip fallback used for every unpublished row. Existing brand assets were reused; no remote image dependency was added and no monochrome conversion was applied.

## 6. Intelligence evaluation methodology

- **Workload**: 16 tasks per route across 9 routes; two tasks repeat three times for consistency, giving 20 attempts per route. Categories: reasoning 5 (logic puzzle, order, probability, logic-inference, scheduling), coding 5 (codegen, debug, technical explanation, LRU, SQL join), instruction 3 (JSON object, parity transform, multi-constraint), factual 3 (element, carbon, insufficient-information).
- **Reference answers**: independently verifiable JSON atoms scored with the existing P3 tolerance (numbers ±0.00001, trimmed exact strings, exact key sets) or explicit rubrics (format pattern plus required tokens). Shape misses score partially where the value is right but the container is wrong.
- **Settings**: identical prompts and neutral system instruction, provider default temperature (not sent), `max_tokens` 4096, 90 s timeout, one retry per failure, real inference through `createNineRouter`; the objective calls carry no tools, the Generative UI calls attach both tools.
- **Baselines**: `gh/gpt-4.1` and `zro-prod/zro/deepseek-v4.1-flash` (Standard), `cx/gpt-6.2-sol` and `cc/claude-opus-5-5` (Premium) ran the same prompts and settings.
- **Provenance gate**: a response only scores when the served model is consistent with the requested route (`src/lib/models/p3-provenance.server.ts`). Free-route substitutions are rejected.
- **Weights**: reasoning 25, coding 25, instruction 15, factual 15 (objective, 80% of the final score); Generative UI 10; speed and reliability 10 (50% speed score, 50% first-attempt validity).
- **Cost**: the objective window billed USD 0.1337 across 180 calls; vision billed USD 0.0343 across 30 calls; the primary Generative UI window billed about USD 1.14 and the recheck window about USD 0.47. Figures come from the gateway usage ledger, not from estimates.

These are internal ZonaLLM scores, not published industry benchmarks, and the report treats them as such.

## 7. Actual evaluation results and baseline comparisons

Objective scores (percentage of achievable points after the retry policy):

| Route | Reasoning | Coding | Instruction | Factual | Objective | Median latency | First-attempt | GenUI | Weighted |
|---|---|---|---|---|---|---|---|---|---|
| Premium baseline - GPT 6.2 Sol | 100 | 100 | 100 | 100 | 100 | 1.12 s | 20/20 | 77 | **97.70** |
| Gemini 4 Hydrogen High | 100 | 100 | 100 | 100 | 100 | 2.93 s | 20/20 | 74 | **97.40** |
| Gemini Helium High | 100 | 100 | 100 | 100 | 100 | 3.19 s | 20/20 | 68 | **96.77** |
| Standard baseline - ZRO DeepSeek V4.1 Flash | 100 | 100 | 100 | 100 | 100 | 1.33 s | 20/20 | 60 | **96.00** |
| DeepSeek V4.1 Flash 1214 | 100 | 100 | 100 | 100 | 100 | 10.87 s | 19/20 | 60 | **94.29** |
| Premium baseline - Claude Opus 5.5 | 100 | 86.67 | 100 | 100 | 95.83 | 2.11 s | 20/20 | 14 | **88.06** |
| Standard baseline - GPT 4.1 | 42.86 | 80 | 100 | 100 | 75.89 | 1.19 s | 20/20 | 88 | **79.51** |
| Qwen 3.8 Flash | 42.86 | 73.33 | 86.67 | 66.67 | 65.06 | 1.10 s | 20/20 | 68 | **68.85** |
| Premium - DeepSeek V4.1 Flash 1017 | 100 | 100 | 100 | 100 | 100 | 1.09 s | 20/20 | 100 | **100.00** |

(The table prints display identity; exact ids are in section 3. The 1017 row was already Premium and is re-measured here, not newly created.)

Interpretation:

- Both Gemini routes and both active DeepSeek Flash releases answered every objective task correctly; the differences among them are latency, Generative UI, and consistency, not correctness.
- Qwen 3.8 Flash is genuinely weaker: it answered the truth-teller puzzle with `P` instead of `Q`, scored 0.5 on two scheduling attempts (`[8, 1]`, `[6, 0]`; expected `[6, 1]`) and 0 on a third (`[7, 2]`), got the LRU triple and both SQL join counts wrong, returned `3/1/1` for the parity task (expected `2/2/1`), and answered the carbon task with an object instead of `[6, 8]`. It is fast and stable, but its reasoning is Standard-grade.
- GPT 4.1 shows a different shape: it failed the same scheduling task three times identically (`[8, 3]`), and also missed the truth-teller question and one SQL join. That consistency is why the two repeated tasks exist: a single success is not evidence.
- Claude Opus 5.5 scored low on Generative UI because it answered the visualization prompts in prose (a strategy question, not an intelligence question); that production strategy is unchanged.

## 8. Standard and Premium classification

| Route | Classification | Credits | Bars | Decision |
|---|---|---|---|---|
| `cor-prod/deepseek-v4-1-flash-1017` | Premium (kept) | 15 | 4 | 100.00 weighted, 100 GenUI, 1.09 s median. The existing Premium tier is now backed by evidence instead of a placeholder. |
| `ag/gemini-4-hydrogen-high` | Premium | 15 | 4 | 97.40 weighted, 100 objective, 74 GenUI, 2.93 s. |
| `ag/gemini-helium-high` | Premium | 15 | 4 | 96.77 weighted, 100 objective, 68 GenUI, 3.19 s. |
| `tokenrouter/deepseek/deepseek-v4.1-flash-1214-free` | Premium | 15 | 4 | 94.29 weighted, 100 objective. Premium is justified by capability, not by the free upstream route: the free queue is slow (10.9 s median, one 120 s timeout), which the row records as `speedClass: slow`. |
| `wus-prod/alibaba/qwen3.8-flash:free` | Standard | 6 | 3 | 68.85 weighted, 65.06 objective; it sits between GPT 4.1 (79.51) and the floor. A free upstream route did not make it Premium. |
| `infer-prod/qwen/qwen4-35b-a3b-uncensored` | Pending (inactive) | 0 | 1 | Reachable, but not eligible for classification; see sections 3 and 14. |

The "High" suffix in the Gemini names carried no weight: the classification follows the measured weighted score and capabilities. No package price, credit allocation, or entitlement rule was changed; the only catalog credit fields touched are the `creditTier`/`creditCostMin` values of the new rows, set through the existing catalog mechanism, and the 1017 row keeps its existing 15-credit Premium setting.

## 9. Vision capability results

Five routes were probed with real attachments (`object-1` identify an object, `ocr-1` read a screenshot, `chart-1` read a chart, `ui-1-explain` explain a UI screenshot, `ocr-1-repeat` for consistency) plus `object-control`, a prompt about the same image sent without it, which must be answered without pretending to see.

| Route | Classification | Route-verified primaries | Control | Evidence |
|---|---|---|---|---|
| `tokenrouter/deepseek/deepseek-v4.1-flash-1214-free` | VERIFIED SUPPORTED | 5/5 | pass | 6/6 gateway-provenance exact route |
| `ag/gemini-helium-high` | VERIFIED SUPPORTED | 5/5 | pass | 6/6 exact route |
| `ag/gemini-4-hydrogen-high` | VERIFIED SUPPORTED | 5/5 | pass | 6/6 exact route |
| `cor-prod/deepseek-v4-1-flash-1017` | VERIFIED SUPPORTED | 5/5 | pass | 6/6 exact route |
| `wus-prod/alibaba/qwen3.8-flash:free` | VERIFIED UNSUPPORTED | 0/5 | pass | every image job was answered by `mimo-v2.6-flash-free`, not by the requested route; only the text-only control matched the route (1/6 provenance rows) |

Consequences already applied: the Qwen row is `capabilities.vision = false` and `visionStatus = unsupported`, so the composer refuses attachments for it and the selector hides the vision indicator; the four supported rows advertise vision and the server-side guard accepts attachments. `infer-prod/qwen/qwen4-35b-a3b-uncensored` remains `unverified` because it was never promoted.

## 10. Full capability compatibility matrix

Verified by real streaming calls with tools attached (`test-results/e1/capabilities/results.jsonl`):

| Route | Text | Streaming | Reasoning output | Tools | Structured output | Context verified | Web search | GenUI strategy |
|---|---|---|---|---|---|---|---|---|
| DeepSeek V4.1 Flash 1214 | yes | yes (first token 31.0 s after cold start) | reasoning tokens in usage (2,223 across 19 of 21 task calls); no reasoning delta streamed | yes | native `json_schema` | probe produced no context rows (recorded as 0) | orchestrated (Tavily) | native tools |
| Gemini Helium High | yes | yes (first token 2.57 s) | hidden reasoning tokens (124) | yes | `json_object` only; strict `json_schema` returns fenced JSON | 5,384 tokens | gateway advertises search; ZonaLLM still uses Tavily | native tools |
| Gemini 4 Hydrogen High | yes | yes (first token 2.82 s) | visible reasoning delta (267 tokens) | yes | `json_object` only | 5,266 tokens | same as Helium | native tools |
| Qwen 3.8 Flash | yes | yes (first token 6.42 s) | none observed | yes | native `json_schema` | 4,890 tokens | orchestrated (Tavily) | native tools |
| DeepSeek V4.1 Flash 1017 | yes | yes (first token 0.99 s) | visible reasoning delta | yes | native `json_schema` | 6,190 tokens | orchestrated (Tavily) | native tools |

Native vs orchestrated is explicit: web search, document extraction, citations, Markdown rendering, Compare Mode, and Generative UI plumbing are ZonaLLM features; only "tools" and "structured output" here are model-native. Helium/Hydrogen report `structuredOutput: false` in the catalog because strict schema mode is not enforceable, yet Generative UI works through verified native tools, which is the architecture's intended fallback. Rich Markdown and streaming were exercised in the capability and GenUI calls, not assumed from metadata.

## 11. Generative UI verification results

Workload: 5 prompts × 9 routes (45 planned jobs), two tools (`render_zona_ui`, `render_zona_visual`), `max_tokens` 8192, 120 s timeout, `stopWhen: isStepCount(4)`. A provider timeout scores 0 in the planned score and is reported separately as coverage.

| Route | Planned score | Per-prompt points (binary-search, discount, architecture, quiz, triangle) | Prompt sum |
|---|---|---|---|
| DeepSeek V4.1 Flash 1017 | 100 | 1 / 1 / 1 / 1 / 1 | 5/5 |
| GPT 4.1 | 88 | 0.4 / 1 / 1 / 1 / 1 | 4.4/5 |
| GPT 6.2 Sol | 77 | 1 / 0 / 1 / 1 / 0.85 | 3.85/5 |
| Gemini 4 Hydrogen High | 74 | 0.4 / 1 / 0.3 / 1 / 1 | 3.7/5 |
| Gemini Helium High | 68 | 0.4 / 1 / 1 / 0 / 1 | 3.4/5 |
| Qwen 3.8 Flash | 68 | 0.4 / 0 / 1 / 1 / 1 | 3.4/5 |
| DeepSeek V4.1 Flash 1214 | 60 | timeout / 1 / 1 / 1 / 0 | 3/5 |
| ZRO DeepSeek V4.1 Flash | 60 | 0 / 0 / 1 / 1 / 1 | 3/5 |
| Claude Opus 5.5 | 14 | 0.4 / 0 / 0.3 / 0 / 0 | 0.7/5 |

Regression checks across all 45 jobs: 44 produced a final answer, 13 individual tool calls were rejected by schema (and retried), leaked tool markup 0, raw JSON shown as text 0, invented image markup 0, missing response header 1 (the same timeout), duplicate-step violations 0 (one GPT 4.1 job legitimately used 4 steps: two visual attempts plus one UI call). Empty final text happened twice: the TokenRouter 120 s timeout and one GPT 6.2 Sol SVG answer whose accepted visualization carried the content, so the text channel was legitimately empty.

Failures were investigated, not suppressed, and produced source fixes:

- **Unknown envelope keys rejected the whole spec** (`reason` added by models next to `version`/`id`). The prompt contract now states that unknown keys reject the spec; models stopped adding them (commit `1ec9c9f`).
- **Boolean literals were rejected by the calc schema**, so toggles could not drive comparisons. `CalcExpression` and `calcLiteralValueSchema` now accept booleans (commit `3e38cff`).
- **`Progress` and `Metric` did not accept `{"state": ...}` bindings**, and the catalog text said otherwise. Both component metadata and prompt text were aligned with the schema (commit `3e38cff`).
- **Tool handlers returned `{accepted:true}` unconditionally**, so an invalid spec looked successful and left an empty assistant turn. `readGenerativeUiToolSpec`/`readVisualizationToolSpec` now return a typed failure reason and the handlers propagate it, which is why later runs show an explicit retry step instead of a silent dead end (commit `3e38cff`).
- Remaining schema rejections (`sequence-edge-variant-required`, SVG geometry conflicts) are model errors caught by design; the tool retry loop recovers most of them, and the supplementary recheck shows every targeted pair eventually producing a valid spec.

The supplementary recheck (`attempts-final.jsonl`, 12 unique prompt-route pairs, 16 rows) ended with a valid row for every pair; four TokenRouter rows were free-route 429s before success. It is supplementary evidence and does not rescore the suite.

## 12. Streaming and inference reliability

- All five active new/refreshed routes stream token deltas through the real client; first-token times were 0.99 s (1017), 2.57 s (Helium), 2.82 s (Hydrogen), 6.42 s (Qwen), 31.0 s (1214 cold start).
- Objective reliability: 20/20 first-attempt for every route except TokenRouter 1214 (19/20; one 429 with `reset after 1s`, retried successfully). The 1017 and Qwen routes had zero errors.
- Generative UI reliability: 44/45 jobs produced a final answer; the single miss was the TokenRouter 120 s timeout on the ordinary binary-search prompt. The same prompt succeeded on `zro-prod` in 67.5 s; the TokenRouter run itself was not retried after the 120 s timeout, so its queue cost remains unmeasured beyond that failure. It is recorded on the row as `speedClass: slow`.
- Provider errors observed: TokenRouter free-route 429 (objective) and a 120 s client abort (Generative UI), WusRouter image fallback to `mimo-v2.6-flash-free`, Mercury `402 free tier limit reached`, MiniMax timed out at both 90 s and 200 s, Gemini 3.8 `404 NOT_FOUND`.

## 13. Provider errors and unavailable models

| Route | Result | Action |
|---|---|---|
| `ic-prod/mercury-3` | HTTP 402 `free_tier_quota_exceeded` (upstream credits exhausted) | Retired from the active catalog; display name preserved for history |
| `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b` | Preflight 200, but it was the only P1 model whose Generative UI strategy was hard-coded to markdown | Retired; the markdown-only override was removed with it |
| `nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | Preflight 200 | Retired per owner's discontinuation request |
| `ag/gemini-3.8-flash-high` | HTTP 404 `Requested entity was not found` | Retired; superseded by Helium/Hydrogen |
| `nvidia/minimaxai/minimax-m3.1-flash` | No answer within 90 s; a manual retry with a 200 s deadline also timed out | Kept registered but set `inactive` with a recorded reason; not deleted |
| `nous/tencent/hy4-flash:free` | Already retired before E1 | Untouched |

No 9Router configuration was edited; every probe used the configured gateway and credentials.

## 14. Safety and public-service eligibility

- `infer-prod/qwen/qwen4-35b-a3b-uncensored` is an OpenUncensored abliterated fine-tune, not an Alibaba release. The publisher's own post describes removing refusals from the base model. For a public-facing service that is a policy exclusion independent of capability, and the base weights have no upstream safety tuning, so the row is `inactive`, `evaluationStatus: inconclusive`, credits 0, and it is excluded from Auto routing and Compare Mode. The reason is stored in `model_settings.disabled_reason` and shown by the selector as "Tidak tersedia".
- The four enabled routes are official developer releases served by the gateway. No safety filter was disabled, and the attachment boundary still enforces verified vision server-side.
- No credentials appear in code, migrations, logs, or this report. The evaluation scripts read `NINE_ROUTER_BASE_URL`/`NINE_ROUTER_API_KEY` from the environment.

## 15. Discontinued model references discovered

- Active rows retired this phase: `ic-prod/mercury-3`, `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b`, `nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`, `ag/gemini-3.8-flash-high`.
- `src/lib/generative-ui/capability.ts` carried retired ids in `PROBE_TOOL_MODELS` and a `PROBE_MARKDOWN_ONLY_MODELS` override for the Nemotron Lightning route; both were removed so the live catalog no longer depends on dead routes.
- Historical compatibility: retired rows stay in `model_catalog` with their display names and are returned by `findHistoricalModelLabel`, so old conversations and Compare runs render "Mercury 3", "Nemotron 3.5 Lightning", "Nemotron 3 Nano Omni", "Gemini 3.8 Flash (High)". `getPublicCatalog()` filters retired rows from the selector.
- Legacy static data in `src/lib/models/registry.ts` still contains historical entries (including the retired Gemini 3.8 row) because it is the seed history, not the runtime source; it is not read by chat.

## 16. Model registry changes

- `model_catalog`: five requested rows added (four active, one inactive), one existing row re-scored, four rows retired, one row marked inactive. Catalog totals moved from 44 rows (18 active, 2 inactive, 24 retired) to 49 rows (17 active, 4 inactive, 28 retired). Active Premium rows went from 11 to 10: Mercury 3, MiniMax M3.1 Flash, Nemotron 3 Nano Omni, and Gemini 3.8 Flash (High) left the active set, while three new rows (DeepSeek V4.1 Flash 1214, Gemini 4 Hydrogen High, Gemini Helium High) joined it and DeepSeek V4.1 Flash 1017 stayed.
- `model_settings`: status, reason, and retirement timestamps written for the same ids. DeepSeek V4.1 Flash 1017 was already Premium at 15 credits and keeps that cost; only its evaluation metadata (score, capabilities, vision, category, context) is refreshed. No other pre-existing row changes entitlement or cost.
- Capabilities and vision for the five new/refreshed rows now reflect measurements (`tools`, `structuredOutput`, `reasoning`, `vision`) plus `visionStatus`/`visionEvidence`.
- Migrations: `0029_e1_model_catalog.sql` (rows, settings, capabilities, evidence ref), `0030`/`0031`/`0033` (evidence reference corrections that stay idempotent), `0032` (publisher attribution). Each has a matching Drizzle snapshot and journal entry; `bun x drizzle-kit check` passes and the live database applied all five.
- `model-catalog.bootstrap.json` mirrors every user-visible value (status, capabilities, credits, aliases) for fresh installs, validated by the Zod contract in `src/lib/models/catalog-bootstrap.ts`. The bootstrap format intentionally excludes internal audit columns, so `evidence_ref`, `evaluation_notes`, `vision_evidence`, and `disabled_reason` exist only after migration on an existing database; this is pre-existing behavior, not an E1 regression.

## 17. Model selector changes

No redesign. The new rows flow through the existing component: the same `ProviderIcon` slot (19 px in the trigger, 12-16 px in list rows), same typography, same search (`searchAliases`), same Standard/Premium gating, same keyboard behaviour, same Compare Mode integration, same responsive layout. New behaviours are data-driven only:

- Vision indicator appears for the four verified-supported rows and not for Qwen 3.8 Flash or the inactive variant.
- Inactive row shows the existing "Tidak tersedia" state with its reason instead of disappearing silently, so the disabled model is auditable.
- Qwen 3.8 Flash appears under Standard with 6 credits; the three Premium rows show 15.

The Qwen brand fill was corrected to the official purple; no other visual change was made.

## 18. Regression findings and fixes

| Finding | Root cause | Fix |
|---|---|---|
| Invalid tool input still reported success, leaving an empty assistant turn | `execute` ignored the parsed spec and always returned `{accepted:true}` | Handlers validate, return `accepted:false` with a reason, and the model retries (commit `3e38cff`) |
| Models added `reason` beside `version`/`id`, rejecting the whole spec | Prompt contract did not state that unknown envelope keys are fatal | Contract updated for both tools (commit `1ec9c9f`; tightened again in `3e38cff`) |
| Boolean toggle comparisons failed validation | `CalcExpression` literal union lacked `boolean` | Schema and evaluator accept booleans; unit test covers it (commit `3e38cff`) |
| `Metric`/`Progress` rejected `{state}` bindings the catalog advertised | Component metadata and schema drifted | Metadata and prompt text aligned (commit `3e38cff`) |
| `Progress` binding list omitted numeric state | `stateBindings: ['derived']` | Now `['number','derived']` (commit `3e38cff`) |
| Compare attachment fixture used an inactive model | E1 disabled MiniMax M3.1 Flash, which the fixture paired with GPT 6.2 Sol | Fixture now uses active GPT 4.1 (commit `d534f1c`) |
| Generative UI strategy still special-cased a retired route | Stale override set | Dead ids and the override removed (commits `6af1d30`, `b733eb4`) |

No error was hidden: each fix changes the contract or validation path that actually produced the failure.

## 19. Modified files

```
docs/e1-report.md                                     (new)
src/lib/db/migrations/0029_e1_model_catalog.sql        (new)
src/lib/db/migrations/0030_e1_evidence_ref.sql         (new)
src/lib/db/migrations/0031_e1_evidence_final.sql       (new)
src/lib/db/migrations/0032_e1_uncensored_label.sql     (new)
src/lib/db/migrations/0033_e1_primary_evidence.sql     (new)
src/lib/db/migrations/meta/_journal.json               (modified)
src/lib/db/migrations/meta/0029..0033_snapshot.json    (new)
src/lib/db/model-catalog.bootstrap.json                (modified)
src/lib/generative-ui/calc.ts                          (modified)
src/lib/generative-ui/capability.ts                    (modified)
src/lib/generative-ui/catalog.ts                       (modified)
src/lib/generative-ui/prompt.ts                        (modified)
src/lib/generative-ui/tool.ts                          (modified)
src/lib/generative-ui/visual-prompt.ts                 (modified)
src/lib/generative-ui/visual-tool.ts                   (modified)
public/assets/qwen.svg                                 (modified, official fill)
tests/unit/generative-ui-g3.test.tsx                   (modified)
tests/unit/generative-ui-g4.test.tsx                   (modified)
tests/unit/generative-ui-g5.test.tsx                   (modified)
tests/integration/files.test.ts                        (modified, fixture)
```

Evaluation drivers live under the gitignored `test-results/e1/` and are intentionally not shipped as production code.

## 20. Added or removed dependencies

None. No package was added, removed, or upgraded; no new infrastructure, queue, cache, or service was introduced.

## 21. Verification command results

| Command | Result |
|---|---|
| `bun x tsc --noEmit` | 0 errors |
| `bun x biome check ./src` | 338 files checked, no fixes required |
| `bun run build` | succeeds; Nitro output written, `extract-worker.js` 3.32 MB |
| `bun x drizzle-kit check` | migrations consistent |
| `bun x drizzle-kit migrate` | 0029-0033 applied to the local database; 34 migrations recorded |
| `bun x vitest run tests/unit/generative-ui-*.test.tsx` | 4 files, 132 tests passed |
| `bun x vitest run tests/unit/*` (catalog, selector, entitlement, brand, filter) | 19 files, 223 tests passed |
| `bun x vitest run tests/integration/files.test.ts` | 13 tests passed after the fixture fix (needs schema-valid `GOOGLE_CLIENT_ID`/`MIDTRANS_IS_PRODUCTION` overrides; the local `.env` values do not satisfy the Zod schema) |
| `bun x vitest run tests/unit` (full) | 179 files: 167 pass, 12 fail; 1284 tests: 1273 pass, 11 fail. Every failing file also fails on the pre-E1 commit `761d562` in a clean worktree (artifact planner, auth-pages branding, embed client, env, R2/extract, midtrans/mayar fixtures, P3 cutover), so none is an E1 regression |
| `bun x vitest run tests/integration/model-catalog-db.test.ts` | Not run: the only isolated test database available to this role is owned by `postgres`, and the suite drops schemas it does not own. Recorded as a limitation, not a pass |
| Real inference | availability, capabilities, vision, objective, and Generative UI journals recorded under `test-results/e1/` and referenced by the evidence hashes above |

Verification kinds: source-level (code contracts, schemas, migrations), real-inference (all capability and evaluation claims), integration (attachment Compare flow), and local build. No production deployment was attempted; browser-level production verification remains Phase E5.

## 22. Atomic commit hashes

```
1ec9c9f fix(generative-ui): specify strict spec envelope keys
6af1d30 feat(catalog): integrate verified E1 models and retire stale routes
3e38cff fix(generative-ui): close spec contract gaps found in E1
ffa3add docs(catalog): clarify E1 migration comment
b733eb4 refactor(catalog): pin canonical E1 evidence and drop retired override
bfdab11 fix(catalog): publish the frozen E1 evidence digest
389d0a2 fix(catalog): attribute the uncensored variant to its publisher
28d0a8f fix(catalog): split primary evidence from the GenUI recheck
59099e7 fix(ui): use the official Qwen purple in the brand asset
d534f1c test(compare): compare against an active model in the attachment fixture
```

Base commit: `761d562`. The repository-wide dirty `docs/prompts/p*.md` edits predate this work and were left untouched.

## 23. Remaining limitations and blockers

- MiniMax M3.1 Flash cannot be evaluated or enabled while its provider does not answer; the row stays inactive with a recorded reason. Someone must re-probe it before any future promotion.
- The TokenRouter free route has queue latency: one 120 s Generative UI timeout and occasional 429/503. It is Premium by capability but recorded as slow; a future phase may reclassify by speed if the provider stays slow.
- Helium and Hydrogen are listed with `structuredOutput: false` because strict `json_schema` is not enforceable on the Antigravity adapter. Their Generative UI path relies on verified native tools; if the adapter ever drops tool support, the strategy must fall back to `structured-text`.
- Mercury's 402 is an upstream balance problem, not a code defect; reactivating it requires provider credit.
- The full unit suite keeps 11 pre-existing failures that predate E1 and are out of scope for this phase; they are documented above rather than fixed silently.
- The isolated PostgreSQL catalog suite could not be executed here because the available test database is owned by `postgres` while the app role is `zona`; the suite's `DROP SCHEMA` guard refused, so it stays unverified in this environment. The same SQL paths were exercised against the live database through `drizzle-kit migrate` and `getPublicCatalog`.
- Vision verification covers five routes; the inactive variant is unverified by design and the two baselines used in the objective suite were not re-probed for vision because existing catalog metadata already reflected earlier phases.

## 24. Phase E2 readiness

The catalog is a single, evidence-backed source of truth for E2:

- Every enabled Premium row in the migrated database has verified intelligence, capabilities, vision status, cost, and an evidence reference; `buildPremiumShowcase(await getPublicCatalog())` already returns 10 Premium models across OpenAI (4), Anthropic (2), DeepSeek (2), and Google (2), ready for pricing cards to consume dynamically. Fresh installs get the same public fields from the bootstrap seed.
- Inactive and retired rows are excluded from the public list but keep their display names, so E2 pricing or history surfaces cannot break on missing models.
- No pricing, entitlement, payment, or UI redesign was done in E1; E2 can build on the current values without migration risk.
- The Generative UI contract fixes remove the integration defects that would otherwise surface as empty answers or rejected specs in an E2 demo.

E1 stops here. No automatic progression to E2.
