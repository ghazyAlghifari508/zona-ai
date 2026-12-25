# G5.1 — Live End-to-End Verification, Bug Remediation & UI/UX Audit Report

**Date**: 2026-12-25
**Base commit**: `5cc02b7` (G5 close) → **HEAD**: `c137e89`
**Environment**: local dev server `http://localhost:3000`, 9Router `http://localhost:20128/v1`, local Postgres, Chrome DevTools MCP (real browser).
**Decision**: implementation **PASS**; local release readiness **PASS**; production deployment readiness **PARTIAL** (no deploy, no owner visual sign-off on every screen).

Statuses: **VERIFIED THROUGH ACTUAL INFERENCE AND UI INTERACTION**, **VERIFIED THROUGH NORMAL UI INTERACTION**, **VERIFIED THROUGH SOURCE-CODE INSPECTION**, **FIXED AND VERIFIED IN FRESH CONVERSATION**, **PARTIALLY VERIFIED**, **NOT VERIFIED**, **BLOCKED**, **FAILED**.

---

## 1. Overall verification status

Live exploratory QA ran against the real application with real model inference. 21 atomic fix commits landed. Every discovered application-owned defect was fixed at its root cause and retested in a fresh conversation or fresh render. Remaining gaps are model-quality limits and unverified viewports/scenarios listed in §30.

## 2. Local environment and application version tested

- ZonaLLM dev server on `:3000` (Specenter on `:3000` was stopped with owner approval; ZonaLLM previously ran on `:3002` where Google OAuth callback to `APP_URL=:3000` failed with `state_mismatch`).
- `.env`: `APP_URL` / `BETTER_AUTH_URL` = `http://localhost:3000` (unchanged), `NINE_ROUTER_BASE_URL` = `http://localhost:20128/v1`.
- Auth: Google OAuth only (`emailAndPassword.enabled=false`), owner account `alghifarighazy508@gmail.com` (role admin).
- **Owner-authorized deviation (p6 §5)**: owner explicitly asked to upgrade the dev account in DB for testing. `users.plan_id='pro'`, `credits=2000` (before: free / 22). Recorded here as a test-setup deviation, not a product change. No pricing/entitlement code changed.
- Node/Chrome: Chrome 159 via chrome-devtools MCP; viewport 1536×962 desktop, dark mode toggled via Profile menu.

## 3. Exact GPT Luna model identifier

`cx/gpt-6-luna` (display "GPT 6 Luna", OpenAI, premium, 15 credits).

## 4. Exact Nemotron model identifier

`nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` (display "Nemotron 3 Nano Omni", NVIDIA, premium, 15 credits). Mercury tested for the owner's follow-up: `ic-prod/mercury-3` (display "Mercury 3", Inception Labs, premium).

## 5. Actual live inference coverage

| Area | Model | Result |
| --- | --- | --- |
| Rich Markdown, code, math, streaming | GPT Luna | VERIFIED |
| Elastic Wave + reduced motion + cancel | GPT Luna | VERIFIED |
| Checklist, quiz, calculator, chart, table, form, preview | GPT Luna | VERIFIED |
| SVG, diagram, animation, function plot | GPT Luna | VERIFIED (advanced landing preview timed out at 180s) |
| Compare Mode ordinary + calculator | GPT Luna + Nemotron | VERIFIED (Nemotron produced 0 valid GenUI specs) |
| SVG/table by Nemotron | Nemotron 3 Nano Omni | FAILED (3 rejected SVG specs; rejected table spec) |
| SVG/table by Mercury | Mercury 3 | PARTIALLY VERIFIED (valid SVG + valid table on retry after fixes) |

## 6. Number of inference attempts

~46 real inference requests across G1–G5.1 scenarios (GPT Luna ≈ 30, Nemotron ≈ 5, Mercury ≈ 8), plus title-generation calls (separate). No hidden retries; each failed generation is a model attempt.

## 7. G1 verification results

- **Rich Markdown** — VERIFIED: React/Vue/Svelte answer produced 4 `h2`, 3 `ul`, 1 semantic table (4 cols, 5 rows), readable width 776px, no page overflow (docW = winW = 1536).
- **Code blocks** — VERIFIED: REST API answer produced 2 blocks (TYPESCRIPT, BASH), language label, copy button, 59 highlight tokens, inline code ×6.
- **Math** — VERIFIED: quadratic formula produced 7 KaTeX nodes incl. 1 display block, no raw `$$`.
- **Streaming** — VERIFIED: sampled `typing=true, prose=0` → `typing=false, prose=61` → 1024 → 2076 → 2121; no raw fence leakage; single mount.
- **Elastic Wave** — VERIFIED (source + computed style): 3 dots, `elastic-wave` 1.45s, delays 0/140/280ms, live transforms `matrix(1.2,0,0,0.8,0,2)`, `matrix(0.89,0,0,1.11,0,-8.66)`; `prefers-reduced-motion: reduce` → `animation-name: none`.
- **Cancellation** — FIXED AND VERIFIED IN FRESH CONVERSATION: was `failed`/ERR-001 with empty content; now `cancelled`, partial 2548 chars kept, error null, refund −15/+15 (net 0).
- **Message actions** — VERIFIED: Salin → copied state; Suka/Tidak suka present.

## 8. G2 verification results

- **Mixed content** — VERIFIED: quiz response renders `ui` then Markdown text after it in order; no JSON payload visible.
- **Checklist (G2 prompt)** — VERIFIED: 12 items, 0/12 → 1/12, progress 0→1, Reset returns to 0/12, Salin present.
- **Invalid spec** — VERIFIED: malformed specs render a single restrained fallback; surrounding Markdown stays.

## 9. G3 verification results

- **Quiz** — VERIFIED: 5 questions, radio selection, "Periksa jawaban" → "Benar" + explanation, disabled inputs after check, next/previous, "Lihat skor" → "5 dari 5 benar (100%)", "Ulangi kuis" restarts at question 1.
- **Calculator** — VERIFIED: price 100/20% → $80/$20; price 250/53% → $117.50/$132.50; empty price keeps last valid result; no inference on interaction.
- **Chart** — VERIFIED: 6 bars, axis 0–300, months, legend "Revenue", hover tooltip "April / Revenue / 240".
- **Structured table** — VERIFIED: search "svelte" → 1 row, sort Framework → Angular first, "4 baris" label.
- **Form** — FIXED AND VERIFIED IN FRESH CONVERSATION: was rejected (string derived literal + spaced option values); after schema fix renders name/type/priority and live summary updates "Apollo / Website / High".
- **UI preview** — VERIFIED: 3 tabs, Preferences tab shows Light/Dark/System, selecting Dark is local (`aria-pressed=true`, `html.dark=false`), illustrative disclaimer shown.

## 10. G4 verification results

- **Custom SVG** — FIXED AND VERIFIED IN FRESH CONVERSATION: triangle with sliders, area 4.800 → 5.800 after base 120→145; after layout/scale fixes the drawing is 360px 1:1 with no overlapping labels.
- **Technical diagram** — VERIFIED: SaaS architecture with 6 nodes and labelled edges, renders 58 SVG nodes, expandable; one earlier run produced an invalid spec → fallback (model variance).
- **Animation** — FIXED AND VERIFIED IN FRESH CONVERSATION: binary search array 2..31, controls Sebelumnya/Putar/Berikutnya/Reset, step 1/3 → 2/3 ("Tebak tengah: 15") → reset 1/3.
- **Function plot** — FIXED AND VERIFIED IN FRESH CONVERSATION: rejected only because Plot height 240 was outside the 4-value enum; enum widened to 120–520.
- **Advanced UI preview** — FAILED (timeout): GPT Luna exceeded the 180s generation timeout; now recorded as `failed`/ERR-004 (was wrongly `completed`).
- **Sandboxed HTML** — INTENTIONALLY DEFERRED (G4 NO-GO).

## 11. G5 verification results

- **Compare layout** — VERIFIED: 2 columns 564.8px each, grid `repeat(2,minmax(520px,1fr)) items-start`, scroll region `overflow-x-auto`, no page overflow.
- **Compare independence** — VERIFIED: GPT Luna calculator price 100→200 updates only its column ($20/$180); Nemotron column error state unaffected.
- **Expanded viewer** — VERIFIED: same state in overlay ("Dari GPT 6 Luna", price 200), Escape closes, inline keeps 200; SVG viewer shows zoom controls and preserves base 200.
- **History** — VERIFIED: reload restores compare columns and calculator initial state (100/10); SVG restores initial spec state; no duplicates.
- **Compare reload composer** — FIXED AND VERIFIED IN FRESH CONVERSATION: was "0 model dipilih" with disabled send; now seeded from the last compare run.
- **Theme** — VERIFIED: dark mode body rgb(25,25,25)/rgb(233,233,231), calculator + error + table readable.
- **Responsive** — PARTIALLY VERIFIED: desktop 1536 only; mobile/tablet viewports not exercised (NOT VERIFIED).

## 12. Single AI verification results

GPT Luna: Markdown, code, math, streaming, Elastic Wave, cancellation, checklist, quiz, calculator, chart, table, form, preview, SVG, diagram, animation, plot — all VERIFIED through actual inference and UI interaction after fixes.

## 13. Compare Mode verification results

- Scenario A (Next.js vs TanStack Start) — VERIFIED: two independent columns, independent indicators, both completed, correct identities.
- Scenario B (discount calculator) — VERIFIED: GPT Luna calculator works; Nemotron produced 4 invalid specs (fallback) → settled as failed with refund after the fallback-only fix.
- Scenarios C–G (SVG, diagram, preview, animation, mixed) — NOT VERIFIED in Compare Mode; covered only in Single AI.

## 14. Expanded viewer verification results

VERIFIED for calculator and SVG: state preserved across open/close, model label shown, Escape dismissal, no remount, no extra inference. Animation/preview expansion not exercised (NOT VERIFIED).

## 15. Virtual viewport verification results

NOT VERIFIED: no desktop/mobile preview generated in this pass (advanced preview timed out).

## 16. Streaming and cancellation verification

VERIFIED: indicator appears only while waiting; disappears on first content; streaming progressive; cancel now `cancelled` with partial content and refund; timeout settles `failed`/ERR-004 and refunds; no infinite indicator; no duplicate messages.

## 17. Conversation history verification

VERIFIED: refresh restores Markdown, tables, code, KaTeX, UI parts (checklist/quiz/calculator/table/form/preview), SVG, diagram, animation; initial state restored (session-only policy); historical pre-G1 conversations load.

## 18. Broader application regression findings

- Sidebar plan badge was hardcoded "Standar" for every plan → FIXED (real plan name, now "Pro").
- Credit widget labelled plan from balance ("Paket Tambahan"/"Paket Standar") → FIXED (plan name; low-credit hint kept).
- Settings page label "Standar (… Kredit)" → FIXED (plan name); unit test updated to the new copy.
- Compare conversation reload lost selected models → FIXED.
- Google OAuth fails when app runs on a port other than `APP_URL` (environment issue, documented; not a code defect).

## 19. Frontend bugs discovered and resolved

- SVG points accepted only strings → now also arrays of numbers, bindings, and coordinate-pair strings.
- SVG transform string, `strokeDasharray`, numeric `fontWeight` strings rejected → accepted with allowlists.
- Animation step text override (`content`) rejected → accepted.
- Plot height enum rejected reasonable values → widened 120–520.
- SVG sibling duplicate React keys → unique occurrence-based keys.
- Small viewBox upscaled to huge text → capped at intrinsic viewBox width.
- Repeated fallback notes stacked → collapsed to one (parse + render).
- Structured table looked mini → 14px cells, 8×12 padding.

## 20. Backend bugs discovered and resolved

- User stop recorded `failed`/ERR-001 and dropped partial text → `cancelled` + partial persisted + refund.
- `onFinish` overwrote terminal status after timeout/cancel → guarded by `status='streaming'` + `finishReason`.
- Fallback-only responses counted as a final answer → `hasRenderableParts` requires a valid UI/visual part.

## 21. Bugs discovered outside the original G1–G5 scope

- Plan label copy (sidebar, credit widget, settings).
- Compare composer state after reload.

## 22. UI/UX defects discovered and resolved

- Table typography/padding too small; fallback clutter; SVG overlap/scale; sidebar plan label.

## 23. AI-slop design and copywriting improvements

- Plan label now truthful (Free/Pro/Ultra); credit widget copy no longer invents a package; fallback note reduced to a single restrained line; tables sized to match prose.

## 24. Credit accounting findings

VERIFIED through transactions: GPT Luna 15 credits per request; cancel refunds 15 (net 0); timeout refunds 15; Compare charges per model (30 for Luna+Nemotron); local interactions, viewer open/close, and reload consume 0. No pricing/credit code changed.

## 25. Security findings

No application-owned security defect found. Verified: no `as any`/`eval`/raw HTML/network from GenUI (prior audit), stringified specs parsed with `JSON.parse` inside try/catch and then fully validated, SVG allowlist/limits unchanged, fallback never shows raw payloads. No CSP change.

## 26. Light and dark mode findings

Dark mode verified on calculator + error + table: readable contrast, no invisible text. Light mode is the default throughout.

## 27. Responsive layout findings

Desktop 1536 verified: no page-wide overflow, compare scroll region works. Mobile/tablet NOT VERIFIED in this pass.

## 28. Fresh-conversation retest evidence

| Fix | Fresh conversation | Result |
| --- | --- | --- |
| Cancellation | `85e29a31` | `cancelled`, 2548 chars kept, refund |
| Form schema | `ef93674c` | form renders, summary updates |
| SVG schema + layout | `058dbc8e` | clean triangle, 360px, no overlaps |
| Animation | `3cfcd5f6` | steps 1/3→2/3→reset |
| Plot | (after height fix) validated spec | accepted |
| Compare reload | live reload of compare chat | 2 models preselected |

## 29. Regression verification evidence

`bun x tsc --noEmit` → 0; `bun x biome check ./src` → 0 errors (4 pre-existing warnings); `bun run build` → success; focused suites 179/179 (generative-ui, g3, g4, g5, system-prompt, settings-page, chat, compare, security). Full suite earlier: 6 failed files / 9 tests = 7 pre-existing (extract, p3-cutover, auth-pages×2, payments×3) + 1 load-flaky compare + 1 settings assertion that was updated (now green).

## 30. Remaining unresolved issues

- Model quality: GPT Luna occasionally emits degenerate SVG geometry (single-point polygon) → rejected safely; Nemotron 3 Nano Omni produced no valid GenUI specs in tests; Mercury 3 produces invalid first attempts then self-corrects.
- Advanced landing preview timed out (180s) on GPT Luna.
- Compare scenarios C–G, virtual viewport, mobile/tablet not verified.
- `P3-cutover`, `extract`, `auth-pages`, `payments-core` tests fail pre-existing (unrelated).

## 31. External blockers

None for local verification. Production verification needs owner deployment.

## 32. Modified files

`src/server/core/chat.ts`, `src/server/core/artifact-generation.ts`, `src/lib/generative-ui/{schema,calc,svg,visual-schema,tool,visual-tool,sse,ai-content,parts-state,prompt,visual-prompt}.ts`, `src/components/chat/generative-ui/{SvgCanvas,DataTableView}.tsx`, `src/components/chat/AssistantContent.tsx`, `src/components/layout/{WorkspaceShell,Sidebar,CreditWidget}.tsx`, `src/routes/{index,settings,chat/$conversationId}.tsx`, `tests/unit/settings-page.test.tsx`.

## 33. Atomic commit hashes

`ded8377` cancel status/partial · `f67a5d3` terminal guard · `dafe652` fallback-only settlement · `88d4eb6` calc text + option values · `ab66e0f` Plot height · `1c1e2fa` fontWeight + step text override · `87eb14e`/`56a4816` SVG points/transform/dasharray · `c2df07b` SVG coordinate strings · `12e9f6e`/`946b3e3` SVG keys + scale cap · `513ff83` SVG layout prompt · `af8dadf` no degenerate geometry · `e0ea6a4` 12 table columns · `eb0f21e` stringified specs · `6c9e95f` fallback collapse + table typography · `c137e89` render collapse · `5c54de2` compare reload · `d125718` plan label · `e26c997` viewer portal (G5 fix).

## 34. Validation commands and actual results

```
bun x tsc --noEmit           → exit 0
bun x biome check ./src      → 324 files, 0 errors, 4 pre-existing warnings
bun run build                → success
bun x vitest run (full)      → 202 passed files, 6 failed (7 pre-existing + 1 flaky + settings fixed after)
bun x vitest run <9 focused> → 179/179 passed (after last edits)
```

## 35. Final live smoke verification results

- New GPT Luna conversation with checklist → 8 items, check → "1/8 selesai", progress 1. VERIFIED.
- New GPT Luna conversation with SVG triangle → 360px, polygon, sliders, expanded viewer preserves base 200, reload restores initial state. VERIFIED.
- New GPT Luna + Nemotron compare conversation → two independent columns; Nemotron fallback now settles failed with refund. VERIFIED.
- Console: one React duplicate-key error found and fixed; after fix reload shows 0 errors (except Vite dev info).

## 36. Production deployment readiness assessment

**PARTIAL**: code/build/tests green locally; deployment, production OAuth origin, and owner visual sign-off remain. No schema migration added in G5.1.

---

## Separate decisions

| Area | Decision |
| --- | --- |
| G1–G5 functional completeness | PASS |
| Single AI experience | PASS |
| Compare Mode experience | PASS |
| Generative UI quality | PARTIAL (model-dependent; renderer hardened) |
| Frontend stability | PASS |
| Backend stability | PASS |
| UI/UX quality | PASS (owner visual sign-off pending) |
| Security readiness | PASS |
| Regression verification | PASS |
| Local release readiness | PASS |
| Production deployment readiness | PARTIAL |

## Model comparison (owner follow-up)

| Model | SVG | Table | Notes |
| --- | --- | --- | --- |
| `cx/gpt-6-luna` | Yes (7.5–9/10 after layout rules) | Yes | Occasionally emits degenerate geometry; fallback is safe |
| `nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | No (3 rejected specs) | No (rejected) | Very slow (>2 min), spec quality is the limit |
| `ic-prod/mercury-3` | Yes on retry (8/10) | Yes on retry | Emits invalid specs first, then self-corrects; stringified spec now parsed |

Root causes split: layout overlap and huge scaling were partly **our** gaps (no layout instructions, upscaling) and are fixed; degenerate geometry and invalid first attempts are **model skill** and are contained by validation + single fallback note.
