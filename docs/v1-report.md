# V1 — Production Deployment, Live Verification & Final Remediation Report

**Date**: 2026-12-27  
**Release branch / HEAD**: `main` / `cafe95c8dcbb32af4f4493d9d956da6c0a1bd25b` (the code revision deployed, before this report).  
**Environment**: Altare Docker App `zonallm`, `https://zonallm.my.id`, GHCR image `ghcr.io/ghazyalghifari508/zona-ai`; real authenticated browser via Chrome DevTools MCP.  
**Decision**: Production deployment **PASS**; final verification **PARTIAL**. The deployed release is healthy and a fresh DeepSeek generation completed with rich Markdown, math and interactive visualization. Final GPT Luna and Compare inference were blocked by the legitimate credit balance; the seven-day elapsed trial expiry remains pending.

**Evidence scope**: This report consolidates G5.2, R1, T1 and the V1 deployment/remediation loop through the final production smoke. Supporting local-phase reports: [G5.2](g52-report.md), [R1](r1-report.md), [T1](t1-report.md), [G5.1](g51-report.md). Operational references: [Altare deployment](deployment/altare.md), [D2 production readiness](d2-production-readiness.md). Local, historical production and final-release evidence are distinguished below. No fabricated inference, production clock changes, artificial credit adjustments, authentication bypass, data resets or payment activation were used. The authorized permanent Pro grant was performed through the application UI.

### Evidence status taxonomy

| Label | Meaning |
| --- | --- |
| **VERIFIED IN PRODUCTION THROUGH ACTUAL INFERENCE** | Actual new model output through the production composer, with observed network/rendering results. |
| **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION** | Observed behavior in the production browser; historical responses used only for applicable restoration/layout checks. |
| **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING** | A reproducible local test or controlled local lifecycle/streaming reproduction. |
| **VERIFIED THROUGH SOURCE-CODE INSPECTION** | Implementation or configuration inspected; not equivalent to a live functional result. |
| **FIXED AND VERIFIED IN FRESH CONVERSATION** | An inference-related defect retested with a newly submitted production conversation after the fix. |
| **PENDING ELAPSED-TIME VERIFICATION** | The real seven-day trial interval has not been observed to end. |
| **PARTIALLY VERIFIED** | Some required paths were confirmed; others were not. |
| **NOT VERIFIED** | No applicable observation for the stated environment/release/scenario. |
| **BLOCKED** | An authorization, credit or external dependency prevented the verification. |
| **FAILED** | The observed scenario did not meet the expected behavior. |

---

## 1. Previous production revision

Before V1, Altare reported the following pinned, live image:

- `ghcr.io/ghazyalghifari508/zona-ai@sha256:9b2ed6e0678dc052c025c07d7ff391e6c19128f093f5fb6255d70e17031c0a51`
- `deployedAt`: `2026-12-25T09:44:47.614Z`.
- Recorded as the pre-V1 rollback target before applying the additive schema changes. No commit SHA is asserted for this image without its build mapping.

## 2. Final deployed revision or image digest

| Field | Observed value |
| --- | --- |
| Commit | `cafe95c8dcbb32af4f4493d9d956da6c0a1bd25b` |
| Image index digest | `sha256:bb34ba0ca61b8ab2e99894d7c0628b59237a8252d8985675b4e1b5a171eca266` |
| Linux AMD64 manifest | `sha256:656b2779b0ff18adebfd2ca08c38ab1357d07f43618fe02c3ca1493154c689ba` |
| CI | [52110125639](https://github.com/ghazyAlghifari508/zona-ai/actions/runs/52110125639) — `verify` and `image` both success |
| Altare | `deployedAt=2026-12-27T13:59:07.375Z`, `status=live`, `deployError=null`, `updateAvailable=false` |
| Served assets | `/assets/index-Cl7mNt3y.js` and `/assets/index-P7No8ymf.css` both HTTP 200 |

The published image index digest matched the image inspected for the commit tag and the digest reported by the running Altare server. The final code release is live, not merely built or pushed.

## 3. Deployment commands and actual results

Each release went through the existing CI verification and image publication workflow. All listed CI runs succeeded. Altare deployed immutable digests using `altr docker set zonallm --image ghcr.io/ghazyalghifari508/zona-ai@sha256:<digest>`; the actual sequence was:

| Revision | Deployed image digest | Altare `deployedAt` (UTC, 2026-12-27) |
| --- | --- | --- |
| `7dc884d` | `sha256:627e0fa2610dcde2e8fbf87c0f6450e7810d2f5a7fc4245e9df35e065c87f5a0` | 00:04:11Z |
| `96d94cf` | `sha256:de1198f7c9fcc55ef46be8b0eea74c419c6da5a9ea17653f5e4f5155f3e015c5` | 00:27:11Z |
| `8f54509` | `sha256:6c2c9dc74ee2355bb6e2b8d8fdb564b2fdae5d1ea017cf717c9cac3a01fcd67e` | 02:17:14Z |
| `3ecc487` | `sha256:96ac6f534add7ff73530a975d01565053d70272465b1539ac06d232daecd99e6` | 03:03:16Z |
| `819819c` | `sha256:5ea43980d3d2e1f124e5dd42e54f148247a3fc527c10632058d0ce1d8475985d` | 13:01:36.242Z |
| `cafe95c` | `sha256:bb34ba0ca61b8ab2e99894d7c0628b59237a8252d8985675b4e1b5a171eca266` | 13:59:07.375Z |

Final deployment command (already executed):

```sh
altr docker set zonallm --image ghcr.io/ghazyalghifari508/zona-ai@sha256:bb34ba0ca61b8ab2e99894d7c0628b59237a8252d8985675b4e1b5a171eca266
```

Actual result: `Deploying zonallm with ghcr.io/ghazyalghifari508/zona-ai@sha256:bb34ba0ca61b8ab2e99894d7c0628b59237a8252d8985675b4e1b5a171eca266` (exit 0). Health transitions were polled after deployment, rather than treating the CLI acknowledgement as readiness:

| UTC | Observation |
| --- | --- |
| 13:57:09 | Connection failures while the old container was stopped. |
| ≈13:58:50 | HTTP 502 during startup. |
| 13:59:13–27 | First boot: `Gateway initialization failed: unexpected gateway response`; app exited 1. **FAILED** (first boot only). |
| 13:59:35–50 | Altare automatically restarted the same digest; `Combined container ready` at 13:59:48; health, readiness and root HTTP 200 by 13:59:50. |
| 14:03–14:11 | Repeated checks returned 200; `altr docker info zonallm` confirmed final digest, live, no deploy error. |
| 14:13–14:33 | Final browser smoke start/end health and readiness HTTP 200. |

All earlier deployments also reached healthy status. No V1 environment variable changes, 9Router upgrade, Nginx change or Cloudflare configuration change were made. Production retained `INFERENCE_CONCURRENCY=8`; no `GENERATION_TIMEOUT_MS` override, so the 180,000 ms code default applies.

## 4. Backup and rollback preparation

| Preparation | Actual evidence |
| --- | --- |
| Altare snapshot | `altr snapshots take zonallm`; `altr snapshots ls zonallm --json` reported `completed` for `56d84a34-4e5a-4e76-994d-343fab243e87`, created `2026-12-26T23:52:01.155Z`, 375,239,321 bytes (about 358 MiB). Taken before the first V1 migration. |
| Scheduled R2 backup | Private `zonallm/v1/2026-12-26.tar`, 2,580,480 bytes, last modified `2026-12-26T00:00:57Z`; newest five daily objects (Dec 22–26) present and non-zero. Seven objects in the prefix. |
| Rollback | Pre-V1 digest recorded; subsequent digest chain retained (§37). Persistent `/data` preserved. |

The snapshot completion and R2 object listing were checked using the authorized operational interfaces. An actual restore of this particular archive in an isolated recovery environment is **NOT VERIFIED** in V1. Its existence/size is not a substitute for a restore test.

## 5. Migration results

**VERIFIED THROUGH SOURCE-CODE INSPECTION**: pending migrations delivered with the initial V1 image were additive:

| Migration | Change |
| --- | --- |
| `0026_old_prima.sql` | Adds `generation_runs.content_parts` (JSONB). |
| `0027_yummy_nightcrawler.sql` | Creates `trial_entitlements` and `admin_entitlement_grants`, foreign keys, checks and indexes, including unique active grant per user. |
| `0028_silky_nextwave.sql` | Adds `users.trial_credits` (integer, default 0, not null, non-negative check). |

No DROP, destructive ALTER TYPE, TRUNCATE, user-data deletion or retroactive trial grant. `ON DELETE SET NULL` in the new foreign key is a referential-action declaration, not a data-deletion migration. The T1 changes are 0027–0028; 0026 is the earlier rich-response persistence addition.

`deploy/start.sh` executes pending Drizzle migrations via `deploy/database.ts` under the startup step guard. The migration helper takes an advisory lock, runs the migrations, and propagates failure to the launcher; `set -Eeuo pipefail` and `wait … || fail` prevent starting the application against a failed schema transition. No migration errors were seen in the production rollout logs. `/pricing` returned 200 after migration; the subsequent admin-grant and entitlement UI paths worked against the deployed schema. This is operational and UI evidence of successful rollout, not a claim that a post-deploy SQL journal query was performed.

## 6. Production health verification

| Check | Final result |
| --- | --- |
| `/healthz` | HTTP 200. |
| `/readyz` | HTTP 200, `{"status":"ok"}`. |
| `GET /` | HTTP 200. |
| Unauthenticated `/settings`, `/admin/users` | HTTP 307 to `/auth/sign-in`, then 200; no 500. |
| Authenticated `/settings`, `/admin/users` | Loaded normally; no React hydration errors. |
| Missing conversation document navigation | HTTP 404; page displays "Halaman ini tidak ditemukan.". |
| Server exceptions | Zero `http.server_function_failed` in reviewed final-release logs; no app crash loop after the initial recovered startup failure. |

Health checks were repeated after the final inference. Authenticated page results are **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION**. This is a bounded health/smoke window, not a long-term uptime or load-test result.

## 7. Exact models tested

| Display name / provider | Router model ID | Actual coverage |
| --- | --- | --- |
| GPT 6 Luna / OpenAI | `cx/gpt-6-luna` | **VERIFIED IN PRODUCTION THROUGH ACTUAL INFERENCE** on the initial release (Single AI and the completed Compare column). Final fresh request **BLOCKED**: costs 15, balance 7 before / 1 after final smoke. |
| DeepSeek V4.1 Flash / DeepSeek | `zro-prod/zro/deepseek-v4.1-flash` | **VERIFIED IN PRODUCTION THROUGH ACTUAL INFERENCE** initially and on `cafe95c`. Single-AI success and intermittent failures observed; initial Compare column stalled. |
| MiMo V2.6 Flash | `tokenharbor/mimo-v2.6-flash:free` | **FAILED** incidental Auto-routed request (429, empty content). Not deliberately selected; owner cancelled dedicated MiMo testing. No successful MiMo inference claimed. |
| Mercury 3 | Not selected | **NOT VERIFIED** — owner directive not to test it; credits exhausted. |

No compatibility claim is made for GPT 4.1, Grok 4.7, Nemotron, Mercury 3 or other untested models in this production release. Earlier local renderer/fixture evidence is not production model verification.

## 8. Actual inference attempt count

Counting browser composer submissions (one Compare submission, not two browser requests). Provider-side tool continuations, fallback POSTs and title activity are not counted as additional user submissions.

| Verification | Release | Attempts | Observed outcome | Balance before → after |
| --- | --- | ---: | --- | --- |
| Round 1 | `7dc884d` / grant follow-up `96d94cf` | 10 | Reported 8 real completions, including one partially completed Compare (only Luna completed); two DeepSeek POSTs returned 502 and one Auto→MiMo request returned 429 with empty content. | 85 → 7 |
| Round 2 | `3ecc487` | 1 | DeepSeek `5c5e70b6-a688-4075-96c4-38171d8f1c15`: 502 despite the upstream producing 280 output tokens; refunded. | 7 → 7 |
| Round 3 | `819819c` | 2 | HTTP 200/open frames, but both DeepSeek requests stalled upstream without usable answers; refunded. | 7 → 7 |
| Round 4 (final) | `cafe95c` | 1 | DeepSeek completed; one deduction of 6. | 7 → 1 |
| **Total** | **Four V1 verification rounds** | **14** | **10 + 1 + 2 + 1 composer inference sends**. | 85 → 1 |

The Round 1 comparison counts as one composer send producing two model generations (Luna completed; DeepSeek stalled). Consequently, its reported eight real completions are not eight fully successful user-visible turns, and the Auto→MiMo 429/empty outcome is within the ten sends, not an additional request. Failed single-model requests had zero net credit deduction; the original partial Compare was charged 21 with no refund and is explicitly recorded as a historical settlement defect (§17, §26). No retrospective correction to that production ledger is asserted. No artificial balance restoration was used to extend testing.

## 9. Rich Markdown verification

| Scenario | Actual result | Status |
| --- | --- | --- |
| GPT Luna, initial release, "Jelaskan perbedaan React, Vue, dan Svelte menggunakan tabel dan bullet point." | 1 Markdown table (9 columns), 1 `ul`, 4 `li`; 776 px table at desktop without overflow. The model chose bold text rather than headings; no heading claim. | **VERIFIED IN PRODUCTION THROUGH ACTUAL INFERENCE** |
| DeepSeek initial successful response | 3,268 chars, 2 Markdown tables, 40 KaTeX; no raw tool-call text. | **VERIFIED IN PRODUCTION THROUGH ACTUAL INFERENCE** |
| Final fresh DeepSeek | 3,207 chars, 1 Markdown table, 30 KaTeX, 5 SVG DOM nodes and algorithm animation (§15). | **FIXED AND VERIFIED IN FRESH CONVERSATION** |
| Narrow tables/code | Scroll within `.chat-table-wrap` / `pre` / display-math region rather than the entire page; mobile table cell readability fixed in R1. | **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION** for sampled layouts; additional local evidence in [R1](r1-report.md). |

## 10. Mathematical rendering verification

- G5.2 normalized `\(...\)`, `\[...\]`, and guarded unambiguous `$...$` math before `remark-math`, preserving currency, code spans/fences and existing `$$...$$`. It also handles nested delimiters, list/blockquote placement and repeated normalization. **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING** (`markdown.test.ts`).
- Initial production GPT Luna quadratic-formula request: 7 inline KaTeX nodes but four raw multiline `\[\n…\n\]` display equations; **FAILED** display-math rendering. Root cause: only same-line bracket delimiters were supported. `e8ea4ae` added multiline block normalization; focused Markdown suite 19/19 passed.
- After `e8ea4ae` deployed, reopening conversation `5515025c-b781-4f4f-af85-f15e66e14266` rendered 11 KaTeX nodes, including 4 `.katex-display`, with no raw `\frac`, `\qquad` or bracket delimiters. **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION** (historical restoration, not a new Luna inference).
- On `cafe95c` fresh DeepSeek: 30 `.katex`, including 3 `.katex-display`; zero raw `$$`, `\(`, `\[` or LaTeX commands in visible output. Reload preserved rendering. **FIXED AND VERIFIED IN FRESH CONVERSATION**.
- A fresh final-release GPT Luna quadratic-formula retest is **BLOCKED** by credits; the shared math renderer and restored historical output do not replace that test.

## 11. Broken image verification

**VERIFIED THROUGH DETERMINISTIC LOCAL TESTING** and **VERIFIED THROUGH SOURCE-CODE INSPECTION** ([G5.2](g52-report.md), `7ec1fe6`):

- `isAllowedImageSrc` accepts absolute HTTP(S) sources subject to its host policy; rejects unsafe protocols, relative and internal/private/loopback host references.
- `SafeImage` produces a small fallback note using alt text on rejection/load failure, not a broken icon or oversized panel. Valid images retain bounded responsive dimensions, lazy loading and no-referrer behavior.
- The system prompt forbids invented image URLs and false retrieval claims. No new server proxy or CSP relaxation was introduced.
- `tests/unit/markdown-images.test.tsx` covers allowed/denied sources and the unavailable-image fallback.

A deliberately broken-image model response was not reproduced live in V1: **NOT VERIFIED** through fresh production inference. The absence of a broken image in the final DeepSeek output is not a test of this failure path.

## 12. Raw tool-call handling verification

G5.2 `aa02c0e` added fence/code-aware filtering of leaked provider tool envelopes such as `<tool_call>`, `<function=name>` and special tokens in both native content and structured-text parsing. Legitimate code and prose remain intact; unsupported native tool calls are not executed or rendered as text. **VERIFIED THROUGH SOURCE-CODE INSPECTION** and **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING** (`generative-ui.test.tsx`).

The initial successful DeepSeek output and final fresh DeepSeek output contained no leaked raw tool-call markup or raw JavaScript exception. **VERIFIED IN PRODUCTION THROUGH ACTUAL INFERENCE** for the successful DeepSeek samples; a fresh production sample deliberately reproducing a leaked envelope is **NOT VERIFIED**. Live MiMo leakage retesting is **BLOCKED** by upstream 429 and the owner directive, not claimed fixed from a successful MiMo response.

## 13. Empty response handling verification

| Finding | Remediation / evidence | Status |
| --- | --- | --- |
| Auto picked MiMo, returned 429 and rendered a header-only assistant bubble. | `417a2e2` and `9cd4343` hardened settlement, response construction and safe user-facing errors; `ea59125` adds in-process recently-failing provider cooldown for Auto; `4c2135a` adds empty-completion hydration regression coverage. | **FAILED** initially; **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING** for remediation. |
| Upstream stall could leave a silent card and suppress terminal error. | `94eb86a`, `e4be3bc`, `819819c`, `cafe95c` guarantee terminal deadline/settlement paths in tests, preserve the local error when no final content exists, and prevent transport idle cutoff ahead of the app deadline. | **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING**; final idle-timeout failure branch **NOT VERIFIED** in production. |
| Fresh final DeepSeek | Complete response, persisted content, no empty success, no `generation-error`, no "Model gagal merespons.". | **VERIFIED IN PRODUCTION THROUGH ACTUAL INFERENCE** |

Reasoning-only, tool-only, empty or fallback-only invalid output is not a successful answer. Failure/refund paths and error presentation are covered in the settlement and streaming tests. The final release was not forced into an empty provider response or a fresh Auto→MiMo failure, so live failure-path verification is **PARTIALLY VERIFIED**.

## 14. DeepSeek and MiMo findings

**DeepSeek** (`zro-prod/zro/deepseek-v4.1-flash`): original G5.2 report could not reproduce `Cannot read properties of undefined (reading 'headers')` locally. `9cd4343` validates the response contract and maps exceptions to authored errors; the original exception source remains unconfirmed. Successful production DeepSeek samples contain no such exception.

| Release | Observed failure / success |
| --- | --- |
| `7dc884d` | Two Single-AI 502 `origin_bad_gateway` responses; third attempt succeeded with 3,268 chars. Compare DeepSeek POST reached 9Router but emitted no DONE/ERROR/metrics and no response deltas. |
| `3ecc487` (round 2) | 502 persisted despite initial SSE hardening; 9Router reported `DONE 7061ms`, TTFT 1843 ms, OUT 280 for the recorded attempt. Generated output did not reach the browser; no net deduction. |
| `819819c` | HTTP 200 and flushed SSE comments proved the 502 mitigation, but two DeepSeek requests received no tokens (observed at 475 s and 132 s); no visible terminal error. |
| `cafe95c` | HTTP 200, 19 keepalive pings over the approximately 57 s upstream wait, then a complete 3,207-character answer. **FIXED AND VERIFIED IN FRESH CONVERSATION** for the sampled transport/response failure. |

Root-cause evidence: production 9Router accepted the stalled requests but did not emit DeepSeek terminal metrics. The local gateway had the same `zro-prod/zro/deepseek-v4.1-flash` ID, `zro-prod` prefix and `https://zro.moonmath.ai/v1` base URL. DeepSeek worked in other Single-AI requests (7 of 11 observed that day in the upstream diagnostic sample). There is no demonstrated model-ID/config-sync mismatch; the stall is at the 9Router/upstream-provider stream boundary. Its internal provider cause has not been conclusively isolated. ZonaLLM's transport and settlement weaknesses were nevertheless application-owned and fixed (§29).

**MiMo**: the incidental Auto route selected `tokenharbor/mimo-v2.6-flash:free`, got upstream 429 and originally ended empty. `ea59125` avoids recently failing providers for Auto routing; it does not add quota or guarantee a healthy candidate. The production 9Router account `cubegaming186` was associated with failing MiMo allowance and is relevant to the provider diagnosis. Dedicated MiMo testing was cancelled; no 9Router/provider upgrade or account rotation was performed. Successful MiMo operation remains **BLOCKED** / **NOT VERIFIED**.

## 15. Adaptive visualization results

G5.2 `7fd011d` changes prompt guidance so the model chooses meaningful visuals during ordinary inference, without keyword triggers, a separate classifier or extra inference for visualization selection. Negative examples discourage forced components for greetings, short facts, translations and text-only requests. Animation target IDs were aligned with SVG IDs in `66cf3b8`; malformed components degrade via existing schema validation. **VERIFIED THROUGH SOURCE-CODE INSPECTION** and **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING**.

| Prompt / model | Observed production result | Status |
| --- | --- | --- |
| "Kenapa binary search lebih cepat daripada linear search?" — GPT Luna, initial release | Text + 5 inline KaTeX; no meaningful visualization on this one sample. No repeated prompting to force a visual. | **PARTIALLY VERIFIED** |
| DeepSeek binary-search complexity question, initial release | SVG complexity chart integrated with prose, 2 tables and math. | **VERIFIED IN PRODUCTION THROUGH ACTUAL INFERENCE** |
| "Halo." — DeepSeek | "Halo. Ada yang bisa saya bantu?"; plain text, no forced component. | **VERIFIED IN PRODUCTION THROUGH ACTUAL INFERENCE** |
| "Berapa hasil 5 dikali 8?" — DeepSeek | Bold "40", no visualization. | **VERIFIED IN PRODUCTION THROUGH ACTUAL INFERENCE** |
| Final DeepSeek complexity/explanation prompt (§31), no explicit visualization request | Algorithm animation showing shrinking binary-search range; controls "Sebelumnya", "Putar", "Berikutnya", "Reset"; "Perbesar" viewer; prose, table, math; one restrained fallback line "Komponen tidak dapat ditampilkan." for a second component. | **FIXED AND VERIFIED IN FRESH CONVERSATION** |

The final response confirms that adaptive GenUI can coexist with ordinary explanation and degrade one invalid component without losing the successful answer. It does not establish that every model will choose a visualization on every relevant prompt.

## 16. Explicit visualization results

**PARTIALLY VERIFIED** overall. The production V1 inference budget was spent on natural explanatory prompts, negative controls and defect reproduction rather than a separate explicit calculator/diagram/function-plot/UI-preview matrix.

G5.1 had local actual-inference coverage of explicit calculator, chart, table, form, preview, technical diagram, SVG, animation and function plot scenarios, with some model-dependent fallback/timeout limitations. G5.2 added the animation-ID and adaptive guidance fixes, exercised a local fresh implicit animation, and retained schema/renderer test coverage. See [G5.1](g51-report.md) and [G5.2](g52-report.md). On the final production release an actual implicit algorithm animation rendered (§15); fresh explicit visualization prompts for both target models are **NOT VERIFIED** in V1. Historical/local examples are not counted as final production inference.

## 17. Compare Mode results

Initial production fresh conversation `bfa6d88b-ae6a-4787-85a7-87cd72c685ba`, prompt "Kenapa binary search lebih cepat daripada linear search?", two requested model IDs: `cx/gpt-6-luna`, `zro-prod/zro/deepseek-v4.1-flash`.

- Correct independent column identities; Luna streamed `generation-start` → `text-delta` → `finishReason=stop`, 470 chars of generated content. DeepSeek emitted only `generation-start`; no tokens, terminal event, error or persisted answer. Client metric: `receivedText=false`, `finishReason=none`. The header-only column remained after reload. Total charge was 21 rather than evidence of a refund for the failing column. **FAILED** for independent terminal completion on this sample.
- Production layout at 390: two stacked 358 px columns, `docW=390`; at 768: 520 px columns in a local `1060/720` scroll region, `docW=768`; at 1440: `1160/1160` comparison region, `docW=1440`. Composer usable, identities visible. **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION**. After reload the earlier trigger reported "1 model dipilih" despite the original two-model request; a fresh final-release Compare selection/persistence retest remains outstanding.
- R1 local fresh Compare `40cbf49e-b98f-4dcf-98f0-60f75bf458ea` completed both Luna/DeepSeek columns (513/1,744 chars), with correct identities and no page-wide overflow at 390/768/1280/1440. That confirms the layout and ordinary local path, not the final production behavior under the upstream stall.
- `94eb86a` adds per-generation watchdog/terminal/refund handling; `e4be3bc` hardens SSE failure delivery; `819819c` enforces deadlines when a provider ignores abort; heartbeat and terminal lifecycle fixes are present in the final release. **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING** (Compare terminal/stream guards, multiplex and integration tests, including one stalled model without losing the other result).

A fresh final Luna+DeepSeek comparison costs 21; balance was 7 before the final smoke and 1 afterwards. **BLOCKED**. Overall **PARTIALLY VERIFIED**: application mitigation deployed/tested, historical live blank-column root cause identified at the upstream boundary, final live independent terminal/refund behavior not observed.

## 18. Expanded viewer results

| Scenario | Actual observation | Status |
| --- | --- | --- |
| Initial DeepSeek chart | `Perbesar` opens dialog 1,392×852 inside 1,440×900. Closing with "Tutup" preserves 40 KaTeX and visualization. No new inference POST. | **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION** |
| Final fresh DeepSeek algorithm animation | Dialog at x=24/y=24, 1,392×852, header "Binary search: kandidat menyusut separuh tiap langkah — Dari DeepSeek V4.1 Flash". Open/close preserves content (3,207 chars, 30 KaTeX, 1 table, 5 SVG), model attribution and balance 1. Zero new inference POST while open. | **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION** |
| Mobile viewer | R1 local existing diagram: 374×828 dialog within 390×844, zoom and "Tutup" reachable, inline state preserved. | Local browser evidence; final mobile production viewer **NOT VERIFIED** separately. |

Final animation controls and viewer were real generated content. Other representative component types, editing state inside every viewer, scroll/focus behavior and cross-column viewer independence were not exhaustively re-exercised on the final production release; see G5.1 for earlier calculator/SVG interaction coverage. No claim of universal viewer coverage.

## 19. Mobile composer results

R1 root cause: non-wrapping toolbar with `shrink-0` children overflowed its shrinking control group underneath Send. Fixed via container-relative wrapping, a reserved action column, shrinkable model/skill triggers and a second row for skill, attachment and web controls below 26 rem. Popover and list height are viewport-bounded. Wrapped composer clearance and minimum table-cell width prevent covered messages and mid-word table compression. The desktop ordering, provider logos and tools were retained.

| Viewport | Production evidence | Status |
| --- | --- | --- |
| 320 | Initial live measurements: two rows, textarea width 250 px, Send/controls separated, `docW=320`. | **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION** |
| 390×844 | Final landing and chat: no overlap; `docW=390`. Landing model trigger x31–112, Send x118–150; secondary controls remain on second row. Model popover x31/y247, 340×505 (right 371, bottom 752). | **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION** |
| 390 multiline composer | Final 230-character input exact, height 56→135→56 on landing/chat, clear works; session-storage draft restores exactly on reload. Zero React #185. | **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION** |
| 360 / 430 | R1 local measured composer widths 328 / 398, 74 px two-row toolbar, no overlap or page overflow. | Local browser evidence; not separately retested in V1. |

R1 local Single AI GPT Luna table, mobile dark-mode rich content and stacked Compare layout were inspected with real responses. Physical mobile soft-keyboard inset behavior remains **NOT VERIFIED**; DevTools emulation is not a physical device test.

## 20. Tablet and desktop regression results

| Viewport | Evidence |
| --- | --- |
| 768 | Production: single-row toolbar, no overlap, `docW=768`; Compare confines horizontal scrolling to its comparison region. |
| 820 / 1024 | R1 local measured composer 772 / 664 px; single-row controls; sidebar visible at 1024 without page-wide overflow. |
| 844×390 / 1024×768 landscape | R1 local no overlap, `docW` equals viewport. |
| 1280 | R1 fresh Compare only: local horizontal comparison scrolling, no page overflow. |
| 1440 | Initial and final production composer usable without overlap, `docW=1440`; final 230-character chat/landing input exact, height 56→68→56, zero #185. Expanded viewer fits 1,440×900. |

**VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION** at 768 and 1440; other widths/landscape and R1 light/dark observations are earlier local-browser evidence, not all fresh V1 tests. R1 also checked narrow `/pricing`, `/faq`, `/bantuan`, `/feedback` and `/settings`. Physical keyboard handling, exhaustive orientations, and a fresh final-release dark-theme matrix remain **NOT VERIFIED**.

## 21. Trial registration verification

**VERIFIED THROUGH SOURCE-CODE INSPECTION** and **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING** ([T1](t1-report.md)):

- Better Auth `databaseHooks.user.create.after` invokes the one-time trial initializer. The final implementation lives in `src/server/trial.ts` (`7dc884d` moved it outside the request-auth audit surface). It uses the authoritative activation instant and `TRIAL_DURATION_HOURS=168`, granting seven days of Pro access.
- Trial activation inserts a `trial_entitlements` row with the account PK and `ON CONFLICT DO NOTHING`; account credit update and `trial_grant` ledger entry occur in the same transaction only for a new grant. Repeated/concurrent callbacks, login, refresh and renewal do not restart it. No retroactive trials for existing accounts, no payment requirement or auto-renewal.
- Local T1 verified the server hook path on a seeded throwaway user (not a real Google OAuth callback), then inspected the authenticated trial UI and performed a real Luna inference. Initial trial user plan Pro; "Paket Pro · Pro trial", "7 hari tersisa", and "Akses Pro berakhir pada 3 Januari." were visible. GPT Luna was selectable while entitled and affordable.

A genuine new authorized production registration identity was not available in the V1 verification scope. Actual production OAuth signup, its activation timestamp and the account's immutable seven-day expiry through later sign-ins are **BLOCKED**, not simulated by inserting users or manipulating sessions/database state in production. Trial activation decision PASS refers to the implemented and locally verified activation mechanism, not a completed live registration scenario.

## 22. Trial credit verification

| Policy / test | Observed or inspected result |
| --- | --- |
| Initial allocation | 100 normal registration credits + `TRIAL_CREDITS=300` once = 400 spendable on a new trial account. One `trial_grant` entry. |
| Consumption | Trial bucket first; permanent credits last. Atomic guarded deduction from total and `trial_credits`, including Compare reservations; no negative spendable balance. |
| Active trial example | Local seeded T1 account performed one actual GPT Luna request, "Balas satu kata: halo"; balance 400→385 (15 charged), trial bucket consumed before permanent 100. |
| Expired balance | Remaining trial credits excluded from spendable total even when stored; next deduction clears unusable trial bucket and consumes only permanent credits. Refund restoration is capped; an expired trial refund cannot become spendable permanent credit. |
| Duplicate activation | Repeated and concurrent initialization tested: one row, one 300-credit grant. |
| Independent entitlement | Admin grant does not modify credits or create a trial. Paid prices and allocations unchanged. |

**VERIFIED THROUGH DETERMINISTIC LOCAL TESTING** and **VERIFIED THROUGH SOURCE-CODE INSPECTION** (T1 effective-plan, trial-lifecycle, credits/settlement tests; local trial UI/inference documented separately). Actual production trial-credit allocation/spending on a new account is **BLOCKED** with §21. No production credit injection was used.

## 23. Deterministic expiration verification

`authoritativeNow` uses server time; the local test clock can inject `now` without altering the production clock. Valid only for `now < expiresAt`; at the expiry instant the server resolves Free unless a paid or administrative entitlement survives. Account entitlement read, model authorization, credit balance, pricing/payment summaries, Single AI, Compare and artifact inference use the effective resolver. Cached client/session data cannot extend access.

T1 specifies `paid package` > `admin grant` > `trial` via `highestPlan` in `resolveEffectivePlan`. The implementation selects the highest applicable tier (Ultra is preserved), identifying the paid source before admin before trial at an equal tier; Free applies when no stronger entitlement remains. A permanent Pro admin grant supersedes trial-derived Pro for access/expiry UI, and trial expiry cannot remove paid/admin rights.

**VERIFIED THROUGH DETERMINISTIC LOCAL TESTING** (`effective-plan.test.ts` 12 tests; `trial-lifecycle.test.ts` 20 tests in T1): exact-boundary expiry, injected +8-day account state (`pro`/400 → `free`/100), no new trial on refresh, permanent balance preserved, expired trial credits unusable, insufficient-credit 402 after expiry, premium authorization `ERR-022`/403 for Free, paid/Ultra/admin entitlement preserved, idempotent grant and local revoke. T1 additionally exercised a Free user's actual DeepSeek request (100→94) and rejected a direct premium request via the genuine local session. No conversation data is removed by trial expiry. **VERIFIED THROUGH SOURCE-CODE INSPECTION** for the deployed authoritative resolver; no cron or production clock manipulation.

## 24. Actual elapsed-time expiration status

**PENDING ELAPSED-TIME VERIFICATION**. Seven real days have not been observed for a newly registered production trial account. There is no demonstrated production elapsed-time expiry, downgrade or expiration-boundary inference in this session. The administrative permanent Pro account is not a trial-expiry test identity. Deterministic tests (§23) are deliberately reported separately. Follow-up must use a genuine authorized account, its actual server-recorded expiry and normal sign-in/inference after the required time (§38).

## 25. Administrative Pro grant result

**VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION**.

| Check | Actual evidence |
| --- | --- |
| Exact target | `alghifarighazy508@gmail.com`, display "0023 GhazyNabilAlghifari", existing Admin account. Search `/admin/users` returned "1–1 dari 1" before grant. |
| Initial UI defect | Row actions were disabled for self/protected admin accounts (`isProtected && !user.banned`), preventing the authorized grant despite no server-side prohibition. `96d94cf` enables the menu; only block/delete remain disabled for protected accounts, grant/revoke reachable. Unit/admin-route tests updated. |
| Grant | Normal row menu → "Beri Pro permanen" → dialog showing the exact target → operator retyped the target email. Result: "Pro permanen diberikan ke alghifarighazy508@gmail.com. Kredit tidak diubah." |
| Repeat | "Hibah Pro permanen sudah aktif untuk alghifarighazy508@gmail.com; tidak ada perubahan." |
| Audit | Exactly one "Memberikan Pro permanen" entry, operator "0023 GhazyNabilAlghifari", 27 Des 2026 07.31 (UI local display). No revoke entry. |
| Side effects | Role remained Admin; grant itself did not change credits (67 immediately before/after); existing conversations loaded. Other inference activity changed balances independently. |
| Effective entitlement | Settings Pro, sidebar "Paket Pro", no trial countdown or expiry; premium Luna became selectable when balance allowed. Final settings "Pro (1 Kredit)" and premium option disabled for low credits, not lack of Pro. |

The grant is a separately audited, revocable entitlement, not a stored paid-package or role change. `f8b620e` suppresses trial countdown when a concurrent active trial and a permanent administrative grant coexist (locally verified). Production revoke was not executed on the owner; T1 covered grant/revoke deterministically and in its local UI. The production grant survived all subsequent V1 deployments.

## 26. Credit accounting findings

| Scenario | Actual observation / verified contract |
| --- | --- |
| Normal Single AI deductions | Initial Luna costs 15, DeepSeek costs 6; observed successful deductions consistent with existing prices, e.g. Luna 52→37, DeepSeek 79→73. |
| Final DeepSeek | 7→1 (−6 exactly), one browser inference POST, no duplicate deduction, no negative balance. | 
| Failed/stalled Single AI | Initial two 502s and Auto empty response incurred no net deduction. The round-2 failed and both round-3 stalled requests were refunded, leaving balance 7. |
| Historical Compare defect | Initial Luna+DeepSeek submission charged 21 while DeepSeek stalled and failed to produce content; no refund was made for that column in that run. **FAILED** historically. |
| Corrected failure/Compare path | Deterministic tests cover atomic settlement, per-generation failure/refund, no duplicate settlement when provider callbacks race, and release of capacity. Built local stalled-stream repro after `cafe95c`: one usage −6, one refund +6, terminal `ERR-004`. |
| Viewer/read interactions | Opening/closing final expanded viewer, reading rendered content and ordinary reload left credit at 1; no extra inference POST for the viewer. |
| Administrative Pro grant | No credit/role mutation, idempotent repeat. |

The completed final request and historical successful deductions are **VERIFIED IN PRODUCTION THROUGH ACTUAL INFERENCE**. Failed Single-AI net-zero balances and viewer/grant observations are **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION**. Exactly-once refund/settlement after the fixes is **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING**, not proven by a new production deadline failure. The final successful stream required no refund. No historical Compare ledger adjustment or production artificial top-up was made. Final timeout/refund and fresh Compare accounting remain unexercised live, while the corrected accounting contract passed regression tests.

## 27. Conversation persistence results

| Conversation | Production restoration evidence |
| --- | --- |
| `6d62ebac-67ba-493c-821a-5f576855db2f` (initial DeepSeek math/chart) | Rich content restored; approximately 3,268 chars, 40 KaTeX, 2 tables, 5 SVG nodes, model attribution and "Perbesar" intact; no duplicates. |
| `5515025c-b781-4f4f-af85-f15e66e14266` (Luna Markdown/math) | Markdown table/bullets restored, and after `e8ea4ae` historical display math rendered as 11 KaTeX including 4 display. |
| `4bf3ad49-7227-4d1b-86a8-ac0bc9d38132` (Luna implicit question) | Final document-load HTTP 200, restored 634 chars, 5 KaTeX, correct model identity, single prompt occurrence. Restoration only; not new final Luna inference. |
| `c085294b-9e7d-447b-9173-1909fd75d510` (final fresh DeepSeek) | Reload restored identical 3,207 chars, 30 KaTeX (3 display), 1 table, 5 SVG nodes, one prompt occurrence, one DeepSeek attribution, one fallback line, credit 1 and Pro. No duplicates. |
| `bfa6d88b-ae6a-4787-85a7-87cd72c685ba` (initial Compare) | Luna restored; DeepSeek remained without content because no response had completed. **PARTIALLY VERIFIED**. |

Single-AI restoration is **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION**. Failed requests did not invent stored assistant content. Old conversations remained readable with the updated renderer; no old data was manually repaired to manufacture success. Final Compare restoration after independent success/error, complete message-action/cancellation/regeneration/delete matrix and deliberate deletion of disposable chats are **NOT VERIFIED** in V1.

## 28. Frontend bugs discovered and resolved

| Production defect | Root cause / fix | Evidence after fix |
| --- | --- | --- |
| React #418 on Settings and Admin Users | Date text used implicit timezone; SSR UTC differed from client Asia/Jakarta. `bee19a4` centralizes `DISPLAY_LOCALE` / `DISPLAY_TIME_ZONE`. | **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION**: zero #418 on both pages final. |
| React #185 in message presentation/Compare | Overflow toggle measurement feedback loop and redundant dimension/state updates. `8f54509`: equality-guarded measurement, stabilized toggle. | Focused source/tests and final observed pages clean; final fresh Compare **BLOCKED**. |
| React #185, dropped composer characters | `Composer` resize/layout effect repeated writes and timer, feeding render updates. `3ecc487` removes redundant writes/timer and guards changes. | **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION**: chat route exact multiline input, bounded resize/reset at 390/1440, zero #185. |
| Landing `/` still dropped characters after chat fix | Draft `onDraftChange` → page `setDraft` → `initialContent` synchronization round-trip. `20ef190` breaks the feedback loop while preserving draft storage. | **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION** on `819819c` and `cafe95c`: exact 230/230 chars, reload restore/continued typing/clearing, zero #185. |
| Mobile toolbar overlap / message clearance | Intrinsic-width controls overflowing non-wrapping group; wrapped toolbar coverage and compressed table cells. R1 commits (§35). | **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION** at sampled widths. |
| Raw multiline display math | Bracket normalization omitted multiline blocks. `e8ea4ae`. | **FIXED AND VERIFIED IN FRESH CONVERSATION** for shared DeepSeek renderer; old Luna example restored correctly. |
| Silent empty assistant after stream close | Empty settlement/error replacement by hydrated empty/cancelled run. `417a2e2`, `4c2135a`, `cafe95c`. | **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING**; final real successful chat no empty response. |
| Protected admin grant menu disabled | Entire menu disabled rather than only unsafe protected-user actions. `96d94cf`. | **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION**, exact-target grant/repeat success (§25). |

Final smoke had zero React #185, #418 or other React runtime errors. Non-blocking pre-existing CSP and form-field warnings remain (§33); this is not a claim that every frontend route or browser is bug-free.

## 29. Backend bugs discovered and resolved

| Defect | Root cause / version-controlled remediation | Verification |
| --- | --- | --- |
| Missing/unowned conversation document request returned 500 | Plain Error with `.status` not recognized by server-function/route mapping. `51c1cb0` uses typed application errors, `clientErrorStatus` and route `notFound()`. | **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION**: missing UUID returns 404 page. **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING**: 404/403 status contracts including unowned conversation. |
| Provider exception/raw error / empty answer | Response contract not hardened at all failure boundaries. `417a2e2`, `9cd4343`: validate `Response`, guard headers, categorize/log failure, authored error, failed settlement/refund. Original historical `reading 'headers'` exception source not established. | **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING**; successful DeepSeek has no raw exception. |
| Auto selected recently failing MiMo | No in-process provider failure cooldown. `ea59125` tracks recently failing providers and skips them for Auto where alternatives remain. | **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING**; new production Auto failure/recovery not exercised. |
| Compare column could stall indefinitely | No dependable terminal output/watchdog/refund for silent upstream. `94eb86a` adds terminal control and timeout settlement. | **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING**; final live Compare **BLOCKED**. |
| SSE failures aborted proxied HTTP response (502) | Mid-response exception/abort propagated at stream boundary; headers/first bytes delayed. `e4be3bc` terminalizes stream failures; initial redeploy still 502. `40b4812` flushes `: open`, periodic comments and anti-buffering headers; client accepts/skips SSE comments. | **FIXED AND VERIFIED IN FRESH CONVERSATION**: round 3 POSTs became HTTP 200 (still stalled); final POST 200 and completed. |
| Inference slot leak (`ERR-017`, artifact-context 4/8 failing) | `runCapacityStream` released slot only when downstream drained response body. `1e2eed0` eagerly pumps upstream, releases exactly once at end/error/cancel/timeout; no dependence on consumer draining. | **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING**: `artifact-context` 8/8, `production-capacity` 10/10 on capacity fix, expanded tests after deadlines. |
| Provider ignored abort; generation deadline did not deliver terminal outcome | `819819c` enforces application deadlines independently of upstream honoring abort. Single-AI production still silent because of transport timing (next row). | **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING** for deadline and slow-alive stream behavior. |
| 180 s single-AI idle deadline disarmed before firing | Previous 10,000 ms SSE heartbeat interval equaled Bun's default 10 s transport idle timeout (Nitro Bun preset did not override it). Transport cut the idle connection, request abort cancelled/refunded the run and disarmed its deadline; client refresh replaced local error with hydrated empty run. `cafe95c` reduces heartbeat to 3,000 ms, refreshes messages only with final content, logs `inference.idle_timeout`. Deployed `819819c` server chunks matched local build, excluding a stale build explanation. | **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING**: built local server with a deliberately stalled upstream and 25,000 ms timeout emitted `ERR-004` at ≈26.9 s, failed run, one refund, structured timeout log. **FIXED AND VERIFIED IN FRESH CONVERSATION** for heartbeat bridging a real ≈57 s wait (19 pings); production 180 s terminal timeout itself **NOT VERIFIED**. |
| Trial initializer surfaced in request-auth audit | `7dc884d` moves account-creation initialization to `src/server/trial.ts`; no request-auth bypass. | `security.test.ts` passed; lifecycle and admin authorization tests passed. **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING**. |

Backend stability decision refers to healthy final deployment, corrected application-owned failure handling and the tests above. It does not imply that every upstream provider is healthy.

## 30. UI/UX and copywriting improvements

- R1 keeps model names/provider logos intact, uses a compact trigger and a dedicated mobile action row, retains skill/attachment/web access, prevents clipped messages/tables, and bounds selector overlays. The compare trigger displays "2 model dipilih" in the verified two-selection layout. No unrelated redesign or feature removal.
- GenUI guidance favors meaningful charts, algorithm/architecture diagrams or plain text when more appropriate; unsupported output degrades with concise "Komponen tidak dapat ditampilkan." rather than a raw tool envelope or broken panel. Failed generation uses authored copy such as "Model gagal merespons." instead of a raw runtime exception.
- Entitlement copy reflects actual state: "Pro trial", "7 hari tersisa", "Akses Pro berakhir pada 3 Januari.", "Pro trial telah berakhir." and "Paket Pro". Permanent-grant accounts omit countdown; the Settings note joins parts with ` · `. No subscription/automatic-payment claim, artificial urgency countdown, forced upsell or payment gateway activation.
- Normal administrative confirmation explicitly identifies the account and says credits were not changed (§25). Low-credit options display actual required/balance amounts, e.g. "Butuh 15 (Sisa 1)" rather than wrongly implying that Pro access was revoked.
- Canonical Indonesian locale and Asia/Jakarta display time avoid hydration inconsistencies. Missing conversation displays "Halaman ini tidak ditemukan." with normal navigation back.

**VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION** for owner, responsive controls, final renderer/viewer, safe error/404 and Settings/Admin surfaces; trial-specific copy backed by local T1 browser/deterministic evidence only. No claim of a complete production UX audit of all app pages.

## 31. Fresh-conversation retest evidence

Reproduction prompt for the final DeepSeek sequence:

> "Jelaskan kompleksitas waktu binary search dan linear search menggunakan notasi matematika. Sertakan contoh perhitungannya."

| Release / fresh conversation | Observed result |
| --- | --- |
| `3ecc487` (round 2) / `5c5e70b6-a688-4075-96c4-38171d8f1c15` | 502, origin produced 280 output tokens; no usable answer, refunded, balance 7→7. **FAILED**. |
| `819819c` / `3ebcd627-1a39-4ecc-9e53-6800ee8a16bc` | HTTP 200 + `: open`/`: ping`, generation `7ad10eea-a568-43cf-b57b-366959800ae0`; no data/terminal output after 475 s; balance 7. **FAILED** for answer/deadline. |
| `819819c` / `e42c2cbc-f0e5-41d1-a000-51844d6c1804` | HTTP 200, generation `6394992b-45f6-4ae3-9f8a-965fb4f481f3`; no tokens when observed at 132 s; no answer on reload, balance 7. **FAILED** for answer. |
| **`cafe95c` / `c085294b-9e7d-447b-9173-1909fd75d510`** | **FIXED AND VERIFIED IN FRESH CONVERSATION**: HTTP 200, real DeepSeek response completed after upstream wait, rich content, working animation, persisted after reload; exact deduction 6. |

Final request evidence (one actual composer inference; not a replay):

- Input was byte-exact (122 chars). `POST /_serverFn/99a85b0a…` returned HTTP 200 (browser request 4326); `content-type: text/event-stream; charset=utf-8`, `cache-control: no-cache, no-transform`, `x-tss-raw: true`.
- `x-generation-id: bc3964ff-2314-441c-a5a4-a3ab39032179`; `x-router-model-id: zro-prod/zro/deepseek-v4.1-flash`.
- Sent at `14:25:01.466Z`, app `inference.stream_started`/`inference.first_byte` at `14:25:02Z`. 9Router POST at `14:25:03Z`, then `DONE 57448 ms · TTFT 804 ms · IN 9055 · OUT 10707` at `14:26:00Z`. Completion observed in browser at `14:27:06.9Z`; actual first rendered token time was not continuously sampled (the app first-byte log is not proof of first visible token).
- Captured SSE body: two `: open` and **19 `: ping`** comments before first `data:` frame, consistent with 3 s cadence across the ≈57 s wait and below the 10 s transport idle window.
- Render: 3,207 chars, 30 KaTeX (3 display), 1 Markdown table, 5 SVG DOM nodes, 1 algorithm animation with working controls and "Perbesar", one "Komponen tidak dapat ditampilkan." fallback line. No raw `$$`/`\(`/`\[`, raw LaTeX commands, `generation-error` or "Model gagal merespons.".
- Expanded viewer open/close did not start inference, state preserved; balance 7→1; reload restored same content and model attribution without duplicates; no React errors. Final health/readiness 200.
- No `inference.idle_timeout` in the observed logs because the request succeeded. The production ERR-004 timeout/refund branch is **NOT VERIFIED**; deterministic test evidence in §29.

Final GPT Luna (15 credits) and Luna+DeepSeek Compare (21 credits) were **BLOCKED** by balance, not replaced with previously generated content. Mercury 3 was **NOT VERIFIED** per owner directive.

## 32. Regression verification evidence

| Gate | Observed result |
| --- | --- |
| `bun x tsc --noEmit` | Exit 0, no errors at `819819c` and `cafe95c`. |
| `bun x biome check ./src` | Clean, 338 files at the final revision. |
| `bun run build` | Success. |
| CI `52110125639` | `verify` and `image` jobs green; immutable image published/verified. |
| G5.2 focused tests | 10 files, 185/185 passed (generative-ui G3/G4/G5, Markdown/images/sanitize, system prompt, settlement and error-display). Multiline math follow-up `markdown.test.ts`: 19/19. |
| R1 focused tests | 9 files, 39/39 passed (selectors, Composer draft/disabled/artifact mentions and Compare status). Later composer resize/draft regressions covered by new tests. |
| T1 focused tests | Effective-plan 12 and trial-lifecycle 20 pass; credit/entitlement/payment-settlement and admin/UI suites pass. |
| Capacity/heartbeat work | `artifact-context` 8/8 (previous 4/8 failure corrected), capacity suite 10/10 after `1e2eed0`; 173/173 focused streaming/GenUI/Compare/capacity tests, chat+Compare integration 25/25 at capacity fix. |
| Final `cafe95c` focused gate | 6 unit suites, 160 passed; `tests/integration/chat.test.ts` + `tests/integration/compare.test.ts`, 31 passed; built-server stalled-stream reproduction passed (§29). |
| Security | `security.test.ts` passed (11/11 recorded), including after trial initializer audit-boundary correction. |

**VERIFIED THROUGH DETERMINISTIC LOCAL TESTING**. A full local suite was not uniformly green. Earlier `819819c` run recorded 1,773 passed / 9 failed / 72 skipped (1,854 tests). The failed cases were classified as follows across the regression runs:

| Known non-V1 failure / flake | Evidence |
| --- | --- |
| `tests/unit/extract.test.ts` (1) | Pre-existing PDF extract call expectation (`maxBytes`/`signal`). |
| `tests/unit/p3-cutover.test.ts` (1) | Pre-existing retirement/verified-candidate check. |
| `tests/unit/auth-pages.test.tsx` (2) | Pre-existing sign-in/up brand-link expectations. |
| `tests/integration/payments-core.test.ts` (3) | Pre-existing local environment dependency, `PAYMENTS_ENABLED=false`; not enabled to pass. |
| `tests/integration/admin-pagination-db.test.ts` | Intermittent isolated-schema `DROP SCHEMA` deadlock under parallel full suite; 11/11 passed in isolation. |
| `tests/integration/artifact-compare.test.ts` | Intermittent isolated-schema failure in "two revision targets" under parallel run; passed alone. |
| `tests/integration/chat.test.ts` | Intermittent isolated-schema cleanup/deadlock on deadline cases, not assertion failure; passed in isolation (15/15 at earlier gate, final focused chat+Compare passed). |

The actual V1 artifact-context capacity regression was fixed, not dismissed as environmental. Regression decision PASS refers to green CI, clean type/lint/build, focused suites and isolated rerun evidence; not an assertion of zero local full-suite failures. Remaining parallel-schema flakiness is documented (§36). No code or environment was modified simply to mask unrelated test failures.

## 33. Production runtime findings

- Final startup first failed with an unexpected gateway initialization response, followed by automated restart of the same digest and successful readiness (§3). No subsequent crash loop observed during the smoke window. `http.server_function_failed` count was zero in the inspected final logs; stable boot had no application exception lines of that class. The first boot failure is retained in this report, not hidden by the final health result.
- Production 9Router showed unrelated sidecar noise: xAI token refresh `invalid_grant`, KIRO 403 paid-subscription error, and intermittent tokenharbor MiMo rate limits. No assumption that those providers are healthy. Earlier logs included an aborted SSR response and missing `better-sqlite3` in 9Router; no 9Router upgrade attempted.
- Production limit `INFERENCE_CONCURRENCY=8`; default generation timeout 180,000 ms; heartbeat now 3,000 ms. Final log events `inference.stream_started` and `inference.first_byte` correlate to browser generation/model headers. No `inference.idle_timeout` on the successful request. Additional 9Router POSTs after completion were provider/tool/fallback activity, not additional browser inference requests or extra deductions.
- Final console: zero React #185 / #418 / React runtime errors and no failed inference resources. CSP blocks some font `data:` URLs and eval; form fields without `id`/`name` warnings are pre-existing/non-blocking on the sampled flows. CSP/security controls not relaxed to eliminate warnings.
- Altare Free does not expose real-time CPU/RAM metrics or shell access in this workflow. No unsupported resource-utilization, throughput or uptime numbers and no uncontrolled production load testing.

Security scope: **VERIFIED THROUGH SOURCE-CODE INSPECTION** and **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING** for server-side admin/session and effective-plan guards, exact-unique target resolution, secure premium gating, trial idempotency, spend/refund settlement, typed 404/403 handling, image/tool output policy and concurrency boundaries. **VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION** for existing authenticated owner, normal grant/confirmation/audit, unchanged role/balance on grant, protected-route sign-in redirects and missing conversation 404. No production secrets were exposed, no CSP weakening, no unauthorized entitlement/role grant, no clock/database manipulation, no destructive migration, and checkout remained disabled. Existing Cloudflare Access/tunnel/origin policy was left unchanged (see operational reference); V1 was not a new penetration test or exhaustive external security audit.

## 34. Modified files

Inventory of the consolidated changes from prompt base `f6b9833` through deployed revision `cafe95c` (G5.2, R1, T1 and V1 remediation). Prior prompt edits and this reporting commit are outside the deployed-code diff.

| Area | Files (repository-relative; prefixes shared within each row) |
| --- | --- |
| Chat components (`src/components/chat/`) | `Composer.tsx`, `MarkdownContent.tsx`, `ModelColumn.tsx`, `ModelSelector.tsx`, `SkillSelector.tsx`, `useCompareCardOverflow.ts`, `generative-ui/visual/VisualizationPart.tsx` |
| Layout (`src/components/layout/`) | `CreditWidget.tsx`, `Sidebar.tsx`, `WorkspaceShell.tsx` |
| Admin (`src/lib/admin/`) | `audit-activity.ts`, `format.ts` |
| Inference (`src/lib/ai/`) | `compare-terminal.ts`, `credits.ts`, `inference-capacity.ts`, `multiplex.ts`, `sse-hardening.ts`, `system-prompt.ts` |
| Auth / Markdown | `src/lib/auth/auth.ts`, `src/lib/chat/image-policy.ts`, `src/lib/chat/inline-math.ts` |
| DB (`src/lib/db/`) | `entitlement-cli.ts`, `schema.ts`, `migrations/0027_yummy_nightcrawler.sql`, `migrations/0028_silky_nextwave.sql`, `migrations/meta/0027_snapshot.json`, `migrations/meta/0028_snapshot.json`, `migrations/meta/_journal.json` |
| GenUI (`src/lib/generative-ui/`) | `ai-content.ts`, `parts.ts`, `prompt.ts`, `sse.ts`, `svg.ts`, `tool-call-leak.ts`, `visual-prompt.ts`, `visual-schema.ts` |
| Models / pricing | `src/lib/models/provider-health.ts`, `src/lib/pricing/clock.ts`, `src/lib/pricing/effective-plan.ts`, `src/lib/pricing/entitlement-summary.ts`, `src/lib/pricing/plans.ts` |
| Security / shared utilities | `src/lib/security/concurrency.ts`, `src/lib/utils/constants.ts`, `src/lib/utils/error-status.ts`, `src/lib/utils/server-log.ts` |
| Routes / app | `src/routes/admin/users.tsx`, `src/routes/chat/$conversationId.tsx`, `src/routes/index.tsx`, `src/routes/settings.tsx`, `src/start.ts`, `src/styles/app.css` |
| Server core (`src/server/core/`) | `admin-entitlement.ts`, `chat.ts`, `conversations.ts`, `credits.ts`, `entitlement.ts`, `model-catalog.ts`, `payments.ts` |
| Other server | `src/server/functions/admin-entitlement.ts`, `src/server/trial.ts` (initial `src/server/core/trial.ts` moved in `7dc884d`) |
| Unit tests (`tests/unit/`) | `admin-format.test.ts`, `admin-users-view.test.tsx`, `compare-terminal.test.ts`, `composer-draft-preservation.test.tsx`, `composer-resize.test.tsx`, `conversation-hydration.test.ts`, `effective-plan.test.ts`, `entitlement-summary.test.ts`, `errors.test.ts`, `generation-settlement.test.ts`, `generative-ui-g4.test.tsx`, `generative-ui.test.tsx`, `markdown-images.test.tsx`, `markdown.test.ts`, `production-capacity.test.ts`, `provider-health.test.ts`, `sse-hardening.test.ts`, `system-prompt.test.ts` |
| Integration tests (`tests/integration/`) | `admin-routes.test.ts`, `chat.test.ts`, `compare.test.ts`, `conversations.test.ts`, `trial-lifecycle.test.ts` |
| Reports | `docs/g52-report.md`, `docs/r1-report.md`, `docs/t1-report.md`; `docs/v1-report.md` = this report (documentation-only, after deployed revision). |

No `.env`, proxy/deployment configuration, payment settings or 9Router source/version change in the V1 remediation. Original migration 0026 was already in the base; see §5 for its rollout.

## 35. Atomic commit hashes

All 44 commits between the prompt base `f6b9833` and `cafe95c`, grouped by phase; commit ordering within phases is oldest first. Deployment grouping is tracked separately in §3.

| Phase | Commit | Subject |
| --- | --- | --- |
| G5.2 | `66cf3b8` | fix(generative-ui): align animation target id schema with SVG ids |
| G5.2 | `197a090` | fix(markdown): render guarded single-dollar inline math without touching currency or code |
| G5.2 | `7ec1fe6` | fix(markdown): validate image sources and degrade unavailable images |
| G5.2 | `aa02c0e` | fix(generative-ui): strip leaked provider tool-call markup from text |
| G5.2 | `417a2e2` | fix(chat): surface concise errors and never complete empty generations silently |
| G5.2 | `9cd4343` | fix(chat): harden stream response contract and add structured generation diagnostics |
| G5.2 | `94577a8` | fix(markdown): support LaTeX paren delimiters and guarded single-dollar math |
| G5.2 | `7fd011d` | feat(generative-ui): instruct models to choose visuals adaptively with meaningful compositions |
| G5.2 | `8cb73b5` | docs(g52): record response reliability and adaptive GenUI report |
| G5.2 | `8814344` | fix(markdown): keep inline math normalizer idempotent and escape-safe |
| G5.2 | `cf7158f` | docs(g52): record math normalizer edge cases |
| R1 | `9d912a2` | fix(composer): make toolbar wrap and reserve send/stop column on narrow viewports |
| R1 | `11794fc` | fix(composer): widen compact model trigger so compare selection count fits |
| R1 | `01cbe3a` | docs(r1): record responsive remediation report |
| R1 | `9e8ed2f` | fix(responsive): reserve wrapped-toolbar clearance, keep table cells readable on mobile |
| R1 | `a1bf254` | style(composer): format premium hint class |
| R1 | `bd967e5` | docs(r1): close remaining responsive verification gaps |
| R1 | `9076307` | chore(ui): satisfy lint on model selector and responsive css |
| T1 | `dd21eab` | feat(entitlement): add trial and admin grant schema with pure plan resolver |
| T1 | `8e5f860` | feat(entitlement): resolve trial, admin grants and trial-first credit accounting |
| T1 | `8aa071c` | test(entitlement): cover trial lifecycle, expiry and admin grant deterministically |
| T1 | `3d37f68` | refactor(entitlement): resolve effective plan in payment and pricing summaries |
| T1 | `4860a1b` | feat(ui): surface trial status and effective plan in account surfaces |
| T1 | `d6c0700` | feat(admin): add browser grant and revoke for permanent Pro with audit |
| T1 | `36016b2` | test(admin): mock entitlement server functions in admin route suite |
| T1 | `ce2c265` | docs: add T1 entitlement lifecycle completion report |
| T1 | `f8b620e` | fix(entitlement): suppress trial countdown for admin-granted Pro and join trial notes |
| T1 | `eb28b72` | docs(t1): record live entitlement UI verification |
| V1 | `7dc884d` | fix(entitlement): keep trial initialization outside the request-auth audit surface |
| V1 | `96d94cf` | fix(admin): allow audited Pro grant for protected and self accounts |
| V1 | `51c1cb0` | fix(server): map missing and unowned conversation errors to 404/403 instead of 500 |
| V1 | `e8ea4ae` | fix(markdown): render multi-line bracket display math from models |
| V1 | `94eb86a` | fix(chat): time out and settle stalled compare generations with refund |
| V1 | `ea59125` | fix(models): keep auto routing away from recently failing providers |
| V1 | `4c2135a` | fix(chat): never render an empty completed assistant response |
| V1 | `bee19a4` | fix(ui): make entitlement date text deterministic across SSR and hydration |
| V1 | `8f54509` | fix(chat): stop render loop in message presentation measurement |
| V1 | `e4be3bc` | fix(chat): never abort the HTTP stream when a generation fails mid-response |
| V1 | `3ecc487` | fix(composer): stop the resize re-render loop and keep typed text intact |
| V1 | `40b4812` | fix(chat): flush SSE headers immediately and heartbeat to survive proxied streaming |
| V1 | `20ef190` | fix(composer): stop the landing draft round-trip render loop |
| V1 | `1e2eed0` | fix(security): release inference capacity when the generation stream ends, not when the body drains |
| V1 | `819819c` | fix(chat): enforce generation deadlines even when the provider ignores abort |
| V1 | **`cafe95c`** | fix(chat): make the single-AI idle deadline actually fire on stalled streams |

## 36. Remaining blockers and limitations

| Limitation | Status / scope |
| --- | --- |
| Final GPT Luna inference | **BLOCKED**: needs 15 credits, owner balance 1 (7 before final DeepSeek). Initial inference and historical render restoration do not replace fresh final-release inference. |
| Final Compare inference | **BLOCKED**: Luna+DeepSeek needs 21 credits. Per-column watchdog, refund, terminal event and heartbeat fixes are deployed/tested; final production independent result/terminal/persistence and selection-count retest outstanding. |
| Mercury 3 | **NOT VERIFIED** per owner directive. Dedicated MiMo testing also cancelled; incidental MiMo 429 remains a failed observation. |
| DeepSeek upstream stalls | **PARTIALLY VERIFIED**: sampled production stream successfully recovered after ≈57 s; 9Router/upstream provider can still stall. Identical local model mapping does not prove identical provider-account health. The app cannot guarantee upstream response. |
| 180 s idle deadline / terminal error / refund in production | **NOT VERIFIED**; final stream succeeded. Deterministic local built-server repro emitted `ERR-004` at ≈26.9 s with `GENERATION_TIMEOUT_MS=25000`, failed run and one refund. No production timeout override permitted to force this. |
| Trial signup and expiry | Real authorized new production signup **BLOCKED**; **PENDING ELAPSED-TIME VERIFICATION** for seven-day expiry. Seeded/local tests are not real production registration or elapsed time. Multiple independent-account trial abuse is not claimed prevented; one trial per account enforced. |
| Renderer/viewer coverage | **PARTIALLY VERIFIED**: actual implicit visualization, math, table, animation and viewer succeeded; explicit prompt matrix, induced broken-image/raw-tool/empty scenarios and all viewer interaction variants not freshly exercised on final production. |
| Physical mobile keyboard and full responsive/action matrix | **NOT VERIFIED** beyond the sampled emulated/local layouts and final production smoke. |
| Isolated-schema parallel test deadlocks | Known intermittent flakes in admin pagination, artifact Compare and new chat deadline integration suites; pass alone. Local full suite not wholly green. |
| CSP/form-field warnings | Pre-existing font `data:`/eval CSP and missing form id/name warnings remain; non-blocking in sampled flows. No policy relaxation. |
| Operational limits | First gateway boot failure recovered via restart; no resource telemetry/load or long-term availability proof. Specific pre-V1 R2 archive actual restore **NOT VERIFIED**. |

## 37. Rollback instructions

The current live digest is `sha256:bb34ba0ca61b8ab2e99894d7c0628b59237a8252d8985675b4e1b5a171eca266`. Immediate previous release (`819819c`) is the first code/image rollback candidate:

```sh
altr docker set zonallm --image ghcr.io/ghazyalghifari508/zona-ai@sha256:5ea43980d3d2e1f124e5dd42e54f148247a3fc527c10632058d0ce1d8475985d
```

| Older rollback candidate | Digest |
| --- | --- |
| `3ecc487` | `sha256:96ac6f534add7ff73530a975d01565053d70272465b1539ac06d232daecd99e6` |
| `8f54509` | `sha256:6c2c9dc74ee2355bb6e2b8d8fdb564b2fdae5d1ea017cf717c9cac3a01fcd67e` |
| `96d94cf` | `sha256:de1198f7c9fcc55ef46be8b0eea74c419c6da5a9ea17653f5e4f5155f3e015c5` |
| `7dc884d` | `sha256:627e0fa2610dcde2e8fbf87c0f6450e7810d2f5a7fc4245e9df35e065c87f5a0` |
| Original known-good pre-V1 | `sha256:9b2ed6e0678dc052c025c07d7ff391e6c19128f093f5fb6255d70e17031c0a51` |

Use the same image-setting command with the chosen full digest, preserve `/data`, poll `altr docker info zonallm`, logs and `/healthz`, `/readyz`, `/`. Verify sign-in, account/entitlements, catalog and provider path after any authorized rollback. Earlier remediated-image candidates contain the known defects listed above; select deliberately rather than treating historical health as functional equivalence.

The migrations were additive, but a pre-V1 application can lack the new entitlement semantics; verify schema/business compatibility before reverting to it. Do not drop new tables/columns or restore over live data to roll back code. For data recovery, use the completed snapshot or scheduled R2 archive in an isolated recovery environment with an empty data folder, preserving the old volume and accounting for transactions since backup; follow [Altare backup/recovery instructions](deployment/altare.md#backup-dan-recovery). Validate restored data/readiness before redirecting traffic. No rollback or live restore was executed in V1.

## 38. Required follow-up verification

| Priority | Required verification | Completion evidence |
| --- | --- | --- |
| Release verification | When appropriately authorized credits are available, submit fresh GPT Luna rich Markdown + quadratic multiline formula and a natural visualization-benefiting question on the deployed release. | Actual response, both inline and display math, appropriate visuals/plain answer, network/console clean, correct attribution, persistence and exact deduction. No artificial credit increase solely to report success. |
| Release verification | Fresh Compare Luna+DeepSeek (21 credits), including per-column result/error, selected-model count on reload and independent state. | Actual new two-model response, each column terminalizes independently; successful column stays intact, failed column error/refund if applicable, no duplicate charge, no stale header-only card, correct reload and responsive behavior. |
| Runtime reliability | Check production 9Router `zro` account health, including `cubegaming186`, and compare provider credential/quality with the local `zro-prod` configuration. Rotate/check account only through approved operator procedure if needed. | Observed upstream DONE/error/metrics and actual bounded DeepSeek result; separately observe a genuinely stalled production request reaching normal 180 s `ERR-004`, structured `inference.idle_timeout`, one reversal and visible terminal error, without modifying timeouts/clock or forcing fake output. |
| Trial lifecycle | Use a genuinely new authorized production account through normal signup; record real activation time, single 300 trial credit grant, 400 total initial spendable, premium use and stable expiry through subsequent sign-ins. Wait until its real `expiresAt`. | At/after seven real days: effective Free if no other entitlement, premium inference denied, remaining trial credits unavailable, previously earned permanent balance/conversations retained; no duplicated grant or forced expiry. Separately confirm paid/admin entitlement survives with an appropriate authorized identity. |
| Renderer/UI matrix | Bounded fresh explicit visualization prompts (calculator, diagram, animation/plot, UI preview where appropriate), failure-degradation checks where legitimately reproducible, viewer local interaction/focus/scroll and Compare isolation, physical mobile keyboard, landscape/light/dark and ordinary cancellation/regeneration/copy. | Real output or documented provider limitations, no page-wide overflow, no extra inference on local interactions, correct state/terminal behavior. Do not add unauthorized target models; Mercury 3 and dedicated MiMo remain excluded unless the owner changes the instruction. |
| Regression/operations | Resolve or isolate parallel isolated-schema test deadlocks; keep focused deadline/capacity and trial/security tests gated. Recheck CSP/form-field warnings without weakening security. Monitor normal startup/provider failures and exercise pre-V1 backup restoration only in an authorized isolated recovery environment. | Reliable regression signal, observed health/log results and verified recovery, not a production stress test or destructive restore. |

---

### Final decisions

| Decision area | Verdict | Basis and boundary |
| --- | --- | --- |
| Production deployment | **PASS** | Final pinned `cafe95c` digest live, CI success, health/readiness/root 200 after one recovered startup failure. |
| AI response reliability | **PARTIAL** | Fresh DeepSeek succeeded; 3 s heartbeat and 180 s idle deadline/terminal/refund safeguards deployed and tested locally. Upstream intermittent stalls remain; final GPT Luna retest blocked by credits. |
| Adaptive Generative UI | **PASS** | Actual fresh DeepSeek produced meaningful algorithm animation with math/table, working viewer and restrained fallback. Earlier plain negative controls passed; no universal model claim. |
| Single AI experience | **PARTIAL** | Final DeepSeek complete and persisted; GPT Luna had earlier live evidence but no fresh inference on final release because of credits. |
| Compare Mode | **PARTIAL** | Initial live comparison stalled on the DeepSeek column at the upstream boundary. Watchdog/deadline/heartbeat/settlement fixes tested and deployed; final fresh two-model verification blocked by credits. |
| Responsive UI | **PASS** | Sampled mobile/tablet/desktop composer and Compare layout evidence, final no overlap/page overflow, bounded popover and exact multiline/draft behavior. Physical keyboard/exhaustive matrix not claimed. |
| Frontend stability | **PASS** | Final observed routes zero React #185/#418 or other React errors; known CSP/form-field warnings non-blocking. |
| Backend stability | **PASS** | Final health 200, no `http.server_function_failed` in reviewed stable-release logs; typed 404/403 handling, capacity release, deadlines and stream fixes validated. Upstream reliability distinguished above. |
| Trial activation | **PASS** | T1 one-time seven-day/300-credit activation and locally verified premium inference/entitlement UI; deployed additive schema and server hook. Real new production OAuth registration separately blocked. |
| Trial expiration enforcement | **PARTIAL** | Deterministic boundary/credit/authorization expiry tests pass; **PENDING ELAPSED-TIME VERIFICATION** of the actual seven-day production interval. |
| Administrative Pro entitlement | **PASS** | Authorized exact-target grant/repeat/audit verified live, role and grant-time balance unchanged; Pro survives without trial countdown. |
| Credit accounting | **PASS** | Final −6 exactly, failed Single-AI attempts net zero, tested exactly-once failure/refund settlement. Initial partial Compare charge was a historical defect, not erased; final live Compare/ERR-004 verification outstanding. |
| Security | **PASS** | Focused security and entitlement authorization tests pass; normal audited grant, source policy and authenticated route boundaries preserved without production control weakening. Bounded V1 scope, not a comprehensive security certification. |
| Regression verification | **PASS** | Typecheck/lint/build and CI green; focused suites pass, real capacity regression fixed. Only documented pre-existing deterministic failures and isolated-schema parallel flakiness that passes alone in the recorded local full-suite runs. |

The final application release is deployed and the observed fresh functionality works. Remaining blocked or pending scenarios are explicitly not represented as completed production verification.

---

## Addendum — 2026-12-28 follow-up remediation

**Release**: `main` / `949b846`, deployed to `zonallm` at `https://zonallm.my.id`. **Decision**: PASS for the tested models and the revised Pro credit policy; seven-day elapsed trial expiry remains pending. This addendum **supersedes the affected final decisions and current deployment/rollback details above**. The original 2026-12-27 report (`616fc26`) remains the historical record, including its original 14 inference sends, blocked retests and initial Compare settlement defect. The follow-up adds four new production inference sends, yielding five model generations, after an authorized plan-aware credit reset.

### A. Owner-reported defects and atomic fixes

#### `d39120a` — `fix(chat): emit native SSE terminal frame on successful streams`

Transient red error blink on DeepSeek V4.1 Flash (`zro-prod/zro/deepseek-v4.1-flash`), reproducible in production and locally. The response ultimately succeeded and persisted, but briefly displayed "Model gagal merespons.".

**Root cause (VERIFIED THROUGH SOURCE-CODE INSPECTION)**: `createGenerativeUiSseStream` in `src/lib/generative-ui/sse.ts` translated SDK `text-delta`/`tool-call` parts but ignored `finish`/`error`/`abort`. `hardenSseBody` interpreted EOF without a terminal frame as truncation and synthesized `generation-error` (`ERR-001`). The client briefly rendered `InlineError`; `refreshMessages()` then replaced it with the persisted successful answer.

| Local reproduction | Observed sequence |
| --- | --- |
| Before fix | `text-delta` → fabricated `ERR-001` 240 ms later → close → `InlineError` added 214 ms after close, removed 277 ms later. Persisted success replaced the transient error. |
| After fix | `text-delta` → `generation-finish` (`finishReason=stop`) 279 ms later → close. Zero `generation-error`, zero `InlineError`; reload clean. |

The adapter now parses SDK `finish`/`error`/`abort` and emits exactly one terminal frame: `generation-finish` via `planCompareTerminal` for valid non-error completion, or `generation-error` / `ERR-001` for errors, aborts, empty output or a throw after the SDK finish. This fixes the shared native-tools streaming path, not a DeepSeek-specific special case. The final production retest is below (§C).

**VERIFIED THROUGH DETERMINISTIC LOCAL TESTING**: 5 files changed (+270/−7), including native-tools success route coverage in `tests/integration/chat.test.ts`, `tests/unit/sse-hardening.test.ts` and `tests/unit/generative-ui*.test.tsx`; 12 focused files / 216 tests passed, typecheck zero errors, Biome clean.

#### `949b846` — `feat(entitlement): grant Pro credits and reset to effective plan allocations`

The owner found the permanent admin-granted Pro account still had the Free credit allocation (100/100, "Paket Pro" label only). The previous grant policy did not modify credits, and the admin reset was hardcoded to 100. This commit changes the authorized entitlement/credit policy; the original grant's no-credit-change evidence in §25 remains accurate for that historical grant.

| Change | Implemented contract |
| --- | --- |
| New permanent admin Pro grant | In the grant transaction, raise the target's credit balance to at least `pricingPlans.pro.credits` = **2,000** using `GREATEST(credits, 2000)`. New credits are permanent; existing higher balances and `trial_credits` are preserved. Record the top-up in `credit_transactions` as `refill`; audit metadata includes `creditsBefore`, `creditsAfter`, `creditsGranted`. Concurrent/repeated grants remain idempotent; revoke does not claw back credits. |
| Plan-aware admin reset | `resetDevCreditsCore` / `resetDevCredits` use the canonical effective-plan resolver: Free 100, Pro 2,000, Ultra 10,000. Row update protected by a `no key update` lock; ledger records the delta, audit includes `planId` and allocation. |
| UI/copy | `CreditWidget` reset displays the plan allocation ("Reset 2000 Kredit" for Pro). `/admin/users` grant confirmation says "Hibah baru memastikan saldo minimal 2000 kredit"; `/admin/credits` reset menu/dialog are plan-aware and dev-only gated in production. |
| Existing permanent grants | Replaying an existing grant is still a no-op; the plan-aware admin reset is the supported way to restore this account to the Pro allocation. No new grant was required for the existing owner. |

**VERIFIED THROUGH SOURCE-CODE INSPECTION** and **VERIFIED THROUGH DETERMINISTIC LOCAL TESTING**: 12 files changed (+509/−286, including five test files); isolated PostgreSQL integration suites `trial-lifecycle.test.ts`, `admin-credits.test.ts`, `admin-audit-producers.test.ts`, and admin view unit tests cover allocation, preservation, replay/concurrency, plan-aware reset, ledger/audit and UI behavior. Focused runs: 126 + 18 tests passed; typecheck zero errors, Biome clean (338 files). The *new-grant* credit benefit is verified by these tests; production verification uses the already-granted owner's normal admin reset, not a recreated grant.

### B. Release, regression gates and deployment

| Gate | Actual result on `949b846` |
| --- | --- |
| `bun x tsc --noEmit` | Exit 0, no errors. |
| `bun x biome check ./src` | Clean, 338 files. |
| `bun run build` | Success. |
| Full `bun x vitest run` | 212 passed files / 1,799 passed tests / 7 skipped; 4 failed files / 7 failed tests, all previously documented deterministic failures. |
| Remaining failures | `payments-core` ×3 (`PAYMENTS_ENABLED=false`), `auth-pages` ×2, `extract` ×1, `p3-cutover` ×1; no new failing cases. |
| Required core suites re-run | **12 files / 220 tests passed**: `trial-lifecycle`, `admin-credits`, `admin-audit-producers`, `chat`, `compare`, `artifact-context`, `artifact-compare`, `sse-hardening`, `generative-ui`, `generative-ui-g4`, `admin-credits-view`, `admin-users-view`. |
| Git / CI | Push `616fc26..949b846`; [CI 52136148341](https://github.com/ghazyAlghifari508/zona-ai/actions/runs/52136148341) success (`verify` and `image`). |
| Current deployed image | `ghcr.io/ghazyalghifari508/zona-ai@sha256:8e6a0cf216491a751b776a8f8eb376147ddf15f479f73440f66352ba4d44285e` |
| Previous live / rollback image | `sha256:bb34ba0ca61b8ab2e99894d7c0628b59237a8252d8985675b4e1b5a171eca266` (`cafe95c`). |

The full local suite is not wholly green, but this run contained only the seven established failures; the required regression gate and CI are green. No new isolated-schema failures were recorded in this full run (historical parallel flakiness remains documented).

| UTC, 2026-12-28 | Production rollout observation |
| --- | --- |
| 16:21:39 | Old container stopped. |
| 16:23:07 | First boot encountered the recurring transient 9Router sidecar startup issue (`Gateway initialization failed`). **FAILED** (first boot only). |
| 16:23:29–43 | Altare auto-restarted the same digest; ready at 16:23:43. |
| 16:24:04 | `/healthz`, `/readyz`, `/` all HTTP 200; stable thereafter in the observed window. |
| 16:26:24 | `altr docker info zonallm` confirmed the new digest live. |
| 16:31 and 17:41 | Fresh smoke health checks: `/healthz` 200, `/readyz` 200. |

Served bundle changed from `index-Cl7mNt3y.js` to `index-CKQ_nT_3.js`. Unauthenticated `/settings` and `/admin/users` returned 307 to sign-in then 200, not 500. No `http.server_function_failed` or application ERROR lines in the reviewed post-recovery deployment logs. The recovered first-boot failure is distinct from healthy stable boot.

### C. Fresh production verification on `949b846`

Environment: Chrome DevTools MCP, real authenticated owner `alghifarighazy508@gmail.com` (existing Admin and permanent Pro). Only GPT 6 Luna and DeepSeek V4.1 Flash were selected. Mercury 3 and MiMo were not tested.

#### Pro credit allocation and authorized reset

**VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION**.

| Check | Actual observation |
| --- | --- |
| Initial widget | "43/100 · Paket Pro · 43% tersisa · Reset 2000 Kredit". This is the observed follow-up starting balance, not the previous day's closing balance. |
| Reset | Clicked "Reset 2000 Kredit" via the sidebar; applied immediately, without a dialog. Widget changed to "2000 · Paket Pro · 2000 kredit · Reset 2000 Kredit", no `/100` cap. |
| Admin credit page | `/admin/credits` showed `2.000`; "Sesuaikan saldo" dialog available and works. The development reset row action is intentionally not rendered in production (`devResetEnabled={!import.meta.env.PROD}`): N/A, not a missing production entitlement. |
| Admin grant copy | `/admin/users` grant dialog displayed "Hibah baru memastikan saldo minimal 2000 kredit" and "Paket efektif saat ini: pro · hibah Pro aktif"; owner already granted. No grant replay/top-up claim. |
| Premium access | GPT 6 Luna enabled for Pro with the restored allocation. |

This is verification of the revised product policy through authorized UI interaction. The deterministic grant/reset tests separately verify the ledger, audit, allocation and idempotency contracts. No historical balance/grant evidence is rewritten.

#### GPT 6 Luna — fresh Single AI (previously BLOCKED)

**VERIFIED IN PRODUCTION THROUGH ACTUAL INFERENCE** / **FIXED AND VERIFIED IN FRESH CONVERSATION**: `cx/gpt-6-luna`, conversation `56b766c0-b07c-420e-bf7e-db04d47c7100`.

| Prompt | Actual result | Credits |
| --- | --- | --- |
| "Jelaskan perbedaan React, Vue, dan Svelte menggunakan tabel dan bullet point." | 1 Markdown table, 1 `ul`, 4 `li`, H2 headings, 1,313 chars; complete at 47 s. | 2,000 → 1,985 (−15) |
| "Jelaskan rumus kuadrat dan berikan contoh perhitungannya." (second turn in same conversation) | 11 `.katex`, including 2 `.katex-display`; zero raw `$$`/`\(`/`\[`; 2,069 chars total; complete at 65 s. | 1,985 → 1,970 (−15) |

No `generation-error` or idle timeout. Reload restored 11 KaTeX, 1 table, 4 list items and each prompt once; no duplicates. This closes the previously credit-blocked final Luna rich Markdown and mathematical rendering retest with actual new inference.

#### Compare Mode — fresh GPT 6 Luna + DeepSeek V4.1 Flash (previously BLOCKED)

**VERIFIED IN PRODUCTION THROUGH ACTUAL INFERENCE** / **FIXED AND VERIFIED IN FRESH CONVERSATION**. Conversation `0a803e3e-b534-4e4e-a6f9-65b95517a4ab`, prompt "Kenapa binary search lebih cepat daripada linear search?". Both independent columns streamed and completed:

| Router model ID | Actual visible result |
| --- | --- |
| `cx/gpt-6-luna` | 418 chars, complete, correct Luna attribution. |
| `zro-prod/zro/deepseek-v4.1-flash` | 920 chars, Reasoning toggle, 3 KaTeX, 5 SVG DOM nodes, complete, correct DeepSeek attribution. |

For both generations, server `STREAM_METRICS_SERVER` recorded `hasFinalAnswer=true`, `finishReason=stop`, `settlement=completed`; `eventTypes` included `generation-start,text-delta,generation-finish`. No cross-contamination, `docW=1440`, zero React errors. Reload restored both columns. Balance **1,970 → 1,949 (−21 exactly)**, one composer send with two successful model generations. The historical partial Compare charge in §17 is unchanged; this new successful comparison did not require a failure refund.

#### DeepSeek V4.1 Flash — fresh Single AI / transient-error retest

**FIXED AND VERIFIED IN FRESH CONVERSATION**. Conversation `443b69d9-b4c2-4988-ae78-4c9fe4581b7b`, prompt "Jelaskan kompleksitas waktu binary search dan linear search menggunakan notasi matematika. Sertakan contoh perhitungannya.".

- HTTP 200, `x-generation-id: 69dca2aa-2126-49c2-bc5b-e29b0352d5eb`, `x-router-model-id: zro-prod/zro/deepseek-v4.1-flash`.
- A `MutationObserver` installed before typing recorded error-like text matching `/Model gagal merespons|tidak merespons|Coba lagi|gagal|generation-error|error/i`. `__errLog` remained `[]` at 12 s, 68 s and 113 s: no error UI appeared, including any transient/sub-frame blink. Reload showed no error elements.
- Captured SSE: 2 × `: open`, 21 × `: ping` (≈3 s cadence, ≈63 s pending), 145 `text-delta` frames in the 10,038-byte capture window; zero `generation-error`. 9Router upstream waited ≈64 s then `DONE 64247 ms OUT 11451`. The final `generation-finish` frame was beyond the CDP 10 KB body cap, not directly captured; successful terminal behavior is corroborated by completed render, settlement, persistence and absence of error UI. The local native-tools regression test directly verifies the terminal frame.
- At 113 s: complete 3,511 chars, 32 `.katex` (5 display), 1 table, 2 SVG nodes and interactive algorithm animation with "Sebelumnya", "Putar", "Berikutnya", "Reset" controls, "Perbesar" viewer and "Salin"; zero raw delimiters, zero fallback lines. Reload clean. The observed upstream wait was bridged by heartbeat rather than producing a spurious red terminal error.
- Balance **1,949 → 1,943 (−6)** exactly. Server logged `inference.stream_started` / `inference.first_byte`; no `inference.idle_timeout` or `inference.single_failed`. This successful request does not exercise the 180 s timeout/refund path.

The shared `d39120a` native-tools SSE fix is verified for the observed error blink. The upstream provider delay still exists; this successful sample is not a guarantee of all provider responses or untested models.

#### Credit accounting, persistence and remaining smoke checks

| Follow-up inference | Composer sends | Model generations | Credit path |
| --- | ---: | ---: | --- |
| Luna Markdown + math | 2 | 2 completed | 2,000 → 1,985 → 1,970 |
| Luna + DeepSeek Compare | 1 | 2 completed | 1,970 → 1,949 |
| DeepSeek Single AI | 1 | 1 completed | 1,949 → 1,943 |
| **Total** | **4** | **5 completed** | **−57** |

A final authorized sidebar reset was clicked once more at 1,943, restoring **2,000**. Full observed balance sequence: **43 → 2,000 → 1,985 → 1,970 → 1,949 → 1,943 → 2,000**. Final widget: "Kredit Tersedia 2000 · Paket Pro · 2000 kredit · Reset 2000 Kredit"; Settings: "Pro (2000 Kredit)", no trial countdown. The two resets are the normal ledgered admin operation, not inference requests. Existing V1 send count remains 14; follow-up count is four additional sends.

| Other production check | Observed result |
| --- | --- |
| Settings / Admin Users | Zero React #418; Pro effective plan and admin UI preserved. |
| Missing conversation | `/chat/00000000-0000-4000-8000-000000000000` → 404 page. |
| Historical conversation restoration | `4bf3ad49-7227-4d1b-86a8-ac0bc9d38132` restored 1,417 chars, 5 KaTeX, 36 SVG nodes, no duplicates. It also contains an older later "hi" → DeepSeek exchange not created by this follow-up; not counted as fresh inference. |
| Mobile 390 | `docW=390`, no composer overlap, model popover inside viewport. |
| Console | Zero React #185/#418 across sampled pages; no transient DeepSeek error UI. |
| Runtime logs (`--tail 400`) | Zero `http.server_function_failed`, zero `inference.idle_timeout`, zero `inference.single_failed`. |
| Health | `/healthz` and `/readyz` HTTP 200 at 16:31Z and 17:41Z. |

**VERIFIED IN PRODUCTION THROUGH NORMAL UI INTERACTION** for the non-inference checks, balance/reset observations and reloads. The five completed follow-up generations and exact inference deductions are **VERIFIED IN PRODUCTION THROUGH ACTUAL INFERENCE**.

### D. Revised final decisions (supersede the 2026-12-27 table)

| Decision area | Verdict | Basis and boundary |
| --- | --- | --- |
| Production deployment | **PASS** | `949b846` live at digest `sha256:8e6a0cf216491a751b776a8f8eb376147ddf15f479f73440f66352ba4d44285e`, CI success, health 200 after one recovered startup failure. |
| AI response reliability | **PASS** | For tested models only: fresh Luna and DeepSeek responses with rich Markdown, math, visuals and no error UI. Upstream DeepSeek stalls of tens of seconds remain; 3 s heartbeat and 180 s deadline safeguards retained. |
| Adaptive Generative UI | **PASS** | Fresh DeepSeek produced 2 SVG nodes, interactive algorithm animation and viewer control; Luna rendered table/math. No guarantee of the same visual choice by other models. |
| Single AI experience | **PASS** | Fresh Luna and DeepSeek success and reload verification; Mercury 3 **NOT VERIFIED** per owner directive. |
| Compare Mode | **PASS** | Fresh Luna + DeepSeek both completed independently, correct attribution/terminal metrics, −21 exactly and reload persistence. |
| Responsive UI | **PASS** | Final mobile 390 composer/popup and desktop Compare evidence; earlier R1 and V1 sampled layouts remain applicable. Physical-device and exhaustive viewport matrix outstanding. |
| Frontend stability | **PASS** | Zero React #185/#418 in sampled pages; transient native-tools red blink root-caused, fixed in `d39120a` and absent in observed fresh DeepSeek response. |
| Backend stability | **PASS** | Stable readiness, no observed server-function/idle-timeout/single-failed log events; native SSE terminal and plan-aware transactional fixes validated. Upstream delays distinguished. |
| Trial activation | **PASS** | T1 deterministic activation and locally verified premium use unchanged; actual new production registration previously blocked. |
| Trial expiration enforcement | **PARTIAL** | Deterministic expiry remains verified; actual elapsed seven-day expiry **PENDING ELAPSED-TIME VERIFICATION**. |
| Administrative Pro entitlement | **PASS** | New grant ensures at least 2,000 credits (deterministic transaction/ledger/audit coverage); existing owner verified by normal plan-aware reset, updated grant dialog copy and enabled premium model. |
| Credit accounting | **PASS** | Exact −15/−15/−21/−6 successful inference charges, authorized ledgered reset contract covered; final balance 2,000. Initial V1 partial Compare remains historical, not retrospectively refunded. |
| Security | **PASS** | Existing admin authorization preserved; atomic/idempotent grant and reset, effective-plan authorization and dev-only admin-page reset gate verified within this scope. |
| Regression verification | **PASS** | Typecheck/lint/build and CI green; required 12 suites / 220 tests passed; full run has only the established seven failures. |

### E. Outstanding limitations and rollback

- **NOT VERIFIED**: Mercury 3 (excluded by owner directive); MiMo (not tested in this follow-up). No compatibility claim for untested models.
- DeepSeek production `zro` upstream, including the account `cubegaming186`, still exhibits intermittent stalls. The ≈64 s fresh wait recovered with heartbeats; provider-account health remains an operational follow-up, not evidence of a model-ID mismatch. The internal cause of the provider delay is not claimed resolved.
- **NOT VERIFIED**: actual production 180 s idle-deadline `ERR-004` terminal/refund path; all five follow-up generations succeeded. Earlier deterministic timeout/refund evidence still applies. No forced expiry or fake stalled result.
- **PENDING ELAPSED-TIME VERIFICATION**: actual seven-day Pro trial expiry. Genuine new production trial registration remains separately unverified; no new trial-activation or expiry claim is made from this permanent Pro account.
- `/admin/credits` development-only reset row menu intentionally hidden in production; authorized admin uses sidebar plan-aware reset or "Sesuaikan saldo". New-grant credit top-up is deterministically verified; existing owner grant replay remains a no-op.
- First-boot gateway sidecar failure recovered automatically; no long-term uptime/resource certification. Physical-device, landscape/dark-mode and broader interaction matrices remain **NOT VERIFIED** for this follow-up; R2 archive restore still **NOT VERIFIED**. Previously documented CSP/form-field warnings and isolated-schema parallel flakiness are not claimed eliminated merely because the sampled gates passed.

**Current live digest**: `sha256:8e6a0cf216491a751b776a8f8eb376147ddf15f479f73440f66352ba4d44285e`.

**Immediate rollback candidate** (previously deployed `cafe95c`, replacing the first candidate in §37):

```sh
altr docker set zonallm --image ghcr.io/ghazyalghifari508/zona-ai@sha256:bb34ba0ca61b8ab2e99894d7c0628b59237a8252d8985675b4e1b5a171eca266
```

Preserve `/data` and the existing recovery strategy; recheck deployment, health, logs, entitlement, credit and inference behavior after any authorized rollback. The previous image lacks the new native SSE terminal fix and plan-aware credit behavior; rollback would not undo already-ledgered credit operations. No rollback was executed during this follow-up.

**New atomic commits**: `d39120a` (native SSE terminal frame), `949b846` (Pro credit allocation and effective-plan reset), followed by this documentation-only addendum commit.
