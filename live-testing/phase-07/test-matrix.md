# Phase 07 — Live Test Matrix (living document)

- **Project:** ZonaLLM (`C:/Coding/Web Development/Tanstack-start/zona-ai`)
- **Prompt:** `docs/prompts/p7.md` (Scenario T01–T30)
- **Tester:** Crux-alpha via **Chrome DevTools MCP** (primary), DB/HTTP diagnostics only as support.
- **Repo:** branch `main`, HEAD `4daa882` (clean tree at start).
- **Primary environment:** Local dev `http://localhost:3000` (`bun run dev`, Vite 8 / TanStack Start), real providers.
- **Production (separate, non-destructive smoke only):** `https://zonallm.my.id/` (HTTP 200; deployed commit identity not yet verified).
- **Browser:** chrome-devtools-mcp managed Chrome, `--headless=new`, isolated profile `omp.browser.headless.profile`; default CSS viewport 1536×770 (DPR 1.25; screenshot 1920×962).
- **Account:** owner/admin Google account (`al***@gmail.com`), plan **pro**, role **admin**. Credits baseline **992** (UI + DB). Admin "Reset 2000 Kredit" button deliberately **not used**.
- **Provider:** 9Router `http://localhost:20128/v1` HTTP 200, 1552 router ids; 15/16 active catalog models routable (`auto` is virtual).
- **Real completion smoke (direct router, no app credits):** OK `cx/gpt-6.2-sol`, `cx/gpt-6.1-sol`, `zro-prod/zro/deepseek-v4.1-flash` (0.8s), `tokenharbor/mimo-v2.6-flash:free`, `gh/gpt-4.1`, `gh/gpt-4o`, `cor-prod/deepseek-v4-1-flash-1017` (via UI T01). FAIL `cc/claude-opus-5-5` + `cc/claude-sonnet-5-5` (upstream 403 org OAuth blocked), `ag/gemini-4-hydrogen-high` + `ag/gemini-helium-high` (403 quota reset), `wus-prod/alibaba/qwen3.8-flash:free` (502). **Selected:** frontier `cx/gpt-6.2-sol`; China workhorse `cor-prod/deepseek-v4-1-flash-1017`; light `tokenharbor/mimo` or `gh/gpt-4o`.
- **DB:** Postgres :5432, 41/41 migrations applied, extensions `vector@0.8.2`, `pgcrypto@1.3`.
- **Storage:** real R2 bucket `zona-ai-files` reachable (ListObjects OK). **Tavily:** HTTP 200.
- **Analytics:** no `VITE_GA_MEASUREMENT_ID` in local env → GA never loads locally; consent state machine still testable. Leftover `_ga*` cookies from prior other-port/prod testing.

Status legend: PASS · FAIL · BLOCKED · NOT TESTED.

## Credit ledger (observed, read-only)

| Point | Balance | Δ | Reason |
|---|---:|---:|---|
| Login baseline | 992 | — | DB `users.credits` + UI |
| After T01 (DeepSeek 1017 normal chat) | 977 | −15 | `credit_transactions` type=usage, run completed 9.1s |
| After T02 DeepSeek 1017 (chart+table attempt) | 962 | −15 | run `11b214b5`, 61.7s, 70.4k tok |
| After T02 rerun GPT-6.2 Sol | 947 | −15 | run `2429c770`, 61.7s; plain-markdown output |
| After diagnostic table run DeepSeek 1017 (`d0d289bc`) | 932 | −15 | valid interactive `ui` Table rendered |
| After T02 exact-prompt rerun (`21a5ffa9`) | 917 | −15 | valid `ui-revenue-growth-6m` table, no fallback |
| After T03 web search (`94a06b41`) | 902 | −15 | 5 web sources persisted |

## Scenario matrix

| ID | Feature | Model | Env | Status | Evidence | Notes |
|---|---|---|---|---|---|---|
| T01 | Normal chat baseline (REST vs GraphQL table+code) | DeepSeek V4.1 Flash 1017 (`cor-prod/deepseek-v4-1-flash-1017`) | local dev | **PASS** | `screenshots/T01-rest-graphql-table.png`, `T01-after-refresh.png`; `diagnostics/T01-dom.json`, `T01-refresh.json`; conv `c7a86e45-3ead-43a6-baae-be6bf2d9f518` | Streamed; 1 table (13 rows) + 3 code blocks (`http/js/graphql`); exactly 1 user+1 assistant; 0 artifacts; refresh re-renders with no new run/charge; no console error; no h-overflow. −15 cr. |
| T02 | Interactive visualization (revenue chart + data table) | DeepSeek 1017; rerun GPT-6.2 Sol | local | **PASS (caveat)** | `screenshots/T02-deepseek-chart-and-fallback.png`, `T02-chart-expanded.png`, `T02-gpt-visualization.png`; `diagnostics/c7a8…-run1-parts.json`, `26be…-run0-parts.json` | DeepSeek: valid `visual` SVG chart `grafik-pendapatan-enam-bulan` rendered (axes/2 series), expanded viewer + zoom 100→125→150% + Esc close verified; BUT requested data table emitted as `ui` part → rejected → persisted `ui-fallback` → "Komponen tidak dapat ditampilkan." (no console error). GPT-6.2: no GenUI parts (plain-markdown strategy); gave 2 MD tables + ASCII chart + raw Chart.js HTML fence (not rendered in-app). Investigating validator rejection via temporary `[p7-diag]` logging + focused table rerun. |
| T03 | Web search regression (React news + sources) | DeepSeek 1017 + Tavily | local | **PASS** | `screenshots/T03-web-search.png`; `diagnostics/T03-dom.json`, `T03-search.json`; conv `94a06b41-3f1a-47af-91c0-a5793bdda621` | Real Tavily search: chip "Menelusuri 5 sumber"; 5 rows in `web_sources` (scores 0.68–0.72); 3 source cards + citation popover; anchors real `https` target=_blank rel=noopener; answer has table + 3 inline citations; no raw payload; clean reload → 0 console errors (the earlier `getBoundingClientRect` TypeError stack was `pptr:evaluate` MCP harness noise from a bad uid, not app code). −15 cr. |
| T04 | Plan skill + revision | — | local | PENDING | | |
| T05 | Checklist + persistence + revision | — | local | PENDING | | |
| T06 | Agent Skill generation + download + revision | — | local | PENDING | | |
| T07 | Native PDF + revision | — | local | PENDING | | |
| T08 | Native DOCX | — | local | PENDING | | |
| T09 | Native XLSX formulas + revision | — | local | PENDING | | |
| T10 | Cross-artifact workflow | — | local | PENDING | | |
| T11 | Design Canvas web (3 frames) | — | local | PENDING | | |
| T12 | Canvas interactions | — | local | PENDING | | |
| T13 | Canvas header contract | — | local | PENDING | | |
| T14 | Monaco editor | — | local | PENDING | | |
| T15 | Manual source editing | — | local | PENDING | | |
| T16 | Selected-frame context | — | local | PENDING | | |
| T17 | AI single-frame revision | — | local | PENDING | | |
| T18 | AI add frame | — | local | PENDING | | |
| T19 | Inline text editing | — | local | PENDING | | |
| T20 | Design version history | — | local | PENDING | | |
| T21 | Design source download | — | local | PENDING | | |
| T22 | Mobile canvas + scoped revision | — | local | PENDING | | |
| T23 | Theme compatibility | — | local | PENDING | | |
| T24 | Compare normal chat | — | local | PENDING | | |
| T25 | Compare artifacts | — | local | PENDING | | |
| T26 | Analytics consent | — | local (+prod smoke) | PENDING | `screenshots/T26-01-consent-initial.png` | Initial main-context: consent unset, no gtag; clicked Tolak → stored `denied`, banner gone. **Observed overlap candidate** on landing composer (see BUG-CAND-1). Full matrix pending in isolated contexts. |
| T27 | Responsive viewports | — | local | PENDING | | |
| T28 | Persistence & isolation | — | local | PENDING | | |
| T29 | Error handling & recovery | — | local | PENDING | | |
| T30 | Security browser verification | — | local | PENDING | | |
| CRED | Credit & entitlement verification | — | local | IN PROGRESS | ledger above | Manual ops must cost 0; premium gating to verify. |
