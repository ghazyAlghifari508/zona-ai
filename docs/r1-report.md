# R1 — Responsive UI, Mobile & Tablet Experience Remediation Report

**Date**: 2026-12-27
**Scope**: R1 only (T1 / V1 not started)
**Verification**: Chrome DevTools MCP against live `http://localhost:3000` with the authenticated owner session (pro plan). Agent-browser CLI was broken (`MODULE_NOT_FOUND`); Playwright launches timed out on this machine, so DevTools MCP `emulate`/`navigate_page`/`take_screenshot`/`evaluate_script` were used for viewport emulation and layout measurement.

---

## 1. Composer overlap root cause

**Actual structural cause (measured before fix, 320/360/390/430 px):**

- Toolbar was a single **non-wrapping** flex row: `flex items-center justify-between gap-1 sm:gap-2 min-w-0`, with a left group `flex items-center gap-1 sm:gap-1.5 min-w-0` and a right group `shrink-0 ml-auto`.
- Every control inside the left group was `shrink-0` with hardcoded max widths (model trigger `max-w-[140px]`, skill trigger `max-w-[110px]`, attachment/web `w-8`). Total intrinsic width of the left group = **267 px** at 390 (292 px when the selected model name was long) and **222 px** at 320.
- Because the left group had `min-w-0`, flexbox shrank its box below its children's intrinsic width, while the `shrink-0` children could not shrink. The children overflowed the group's right edge and rendered **under/behind the send button** (measured overlap at 320 and 390: `attachment-btn`/`web-toggle` right edge = 297.9 px vs send button left edge = 257.2 px at 320; 297.9 vs 327.6 at 390).
- Skill label truncated (`max-w-[110px]`) because the trigger was constrained rather than compacted.
- The `justify-between` + `ml-auto` combination reserved no dedicated column for the action; the action shared space with the shrinkable controls.

## 2. Implemented responsive layout strategy

- The composer root is now a **CSS container** (`@container`).
- Toolbar is `flex flex-wrap items-center gap-1.5` (wraps instead of overflowing).
- DOM/visual order:
  - **Row 1 (always):** ModelSelector + Send/Stop action (`order-2 shrink-0`).
  - **Row 2 (container < 26 rem / ~416 px):** Skill + Attachment + Web toggle (`order-3 w-full`).
  - **≥ 26 rem:** secondary controls reorder inline (`@[26rem]:order-1 @[26rem]:flex-1 @[26rem]:w-auto`) — desktop layout is visually identical to before.
- ModelSelector and SkillSelector are now `min-w-0 shrink` (previously `shrink-0`), so their labels truncate gracefully before pushing anything.
- Container-query compaction:
  - Model trigger: `px-2`, 12 px label, `max-w-[170px]` below 22 rem → `px-2.5`, 13 px label, `max-w-[240px]` at ≥ 22 rem.
  - Skill trigger: `px-2`, 12 px label, `max-w-[140px]` below 27 rem → 13 px / `max-w-[200px]` above.
- No negative margins, z-index hacks, absolute positioning, JS resize observers, or new menu system. No feature removed. Popovers remain Radix Popover (existing system).

## 3. Model selector improvements

- Shrinkable trigger; compact label only under narrow container; full names preserved (no abbreviations).
- Official `ProviderIcon` logos untouched.
- Popover content width capped to viewport: `w-[min(340px,calc(100vw-1.5rem))]` (measured at 390: popover x=31, width=340 → fits inside 390 with 19 px margin).
- Model list `max-h-[min(380px,50dvh)]` so the dropdown never exceeds viewport height.
- Compare trigger shows "N model dipilih" with stacked provider icons; label fits at 320 (`max-w-[170px]`, measured 150 px rendered).
- Entitlement logic unchanged.

## 4. Skill and tool accessibility improvements

- Skill, attachment and web-search controls are always reachable: inline on desktop/tablet (≥ 26 rem composer container) and on a dedicated second toolbar row below that width (not hidden, not in a submenu).
- Touch targets remain 32 px circles/pills; skill label no longer clipped at 320/390 (`Tanpa skill` fits fully).
- All existing test IDs preserved (`skill-selector-trigger`, `attachment-btn`, `web-toggle`, `send-button`, `stop-button`, `model-selector-trigger`, `compare-trigger-label`).

## 5. Mobile composer results

Measured after fix:

| Viewport | Composer width | Toolbar height | Overlap | Page overflow |
| --- | --- | --- | --- | --- |
| 320 | 288 | 74 (2 rows) | none | docW = 320 |
| 360 | 328 | 74 (2 rows) | none | docW = 360 |
| 390 | 358 | 74 (2 rows) | none | docW = 390 |
| 430 | 398 | 74 (2 rows) | none | docW = 430 |

- Empty composer, model+send row, skill/attachment/web row verified visually (screenshots at 320/390 light + 390 dark).
- Compare selection at 390: "2 model dipilih" renders in 150 px trigger, no overflow.
- Bottom clearance: message list inner padding-bottom 208 px (Tailwind `pb-44` = 176 + textarea/toolbar) vs composer height 170 → last message bottom 592, composer top 618, gap 26 px at 320 (no content covered).
- Textarea bounded by existing `min-h-[56px] max-h-[240px]`.
- Dark mode verified at 390 (`html.dark`, body rgb(25,25,25), readable toolbar/placeholder).

**Not verified**: real on-screen mobile keyboard inset behavior (no physical device/soft keyboard available in emulation). Safe-area padding uses existing `env(safe-area-inset-bottom)`.

## 6. Tablet layout results

- 768: composer width 720, single-row toolbar height 36 (≥ 26 rem), no overlap, docW = 768.
- 820 / 1024 / 1440: measured composer 772 / 664 / 860, toolbar single row, no overlap, docW = viewport.
- 1024: sidebar visible (280 px) + composer 664 px, layout intact.
- Compare conversation at 768: grid columns 520 px each, comparison region scrolls horizontally (`scrollW 1060` vs `clientW 720`), page `docW = 768` (no page overflow).

## 7. Desktop regression results

- 1440: composer 860 px, toolbar 36 px single row, controls inline in original order (model, skill, attachment, web, … send at right), no overlap, docW = 1440. Visual order restored via `@[26rem]:order-1`.
- Existing unit suites for selectors/composer passed (39/39).

## 8. Compare Mode responsive results

- **Mobile (390):** grid collapses to 1 column (`grid-cols-1`), each column 358 px full width, 4 columns stacked; identities visible (`GPT 6 Luna | OpenAI`, `DeepSeek V4.1 Flash | DeepSeek`, `Mercury 3 | Inception Labs`, `MiMo V2.6 Flash | Xiaomi`); page docW = 390. Composer compare status banner + selection works.
- **Tablet (768):** 2 columns of 520 px inside a horizontally scrollable region; page itself does not overflow; column headers show model + provider with truncation.
- Existing `COMPARE_GRID_CLASS` / `getCompareGridClasses` untouched (unit tests pin these strings).
- `MobileCompareTabs.tsx` is dead code (never imported anywhere in `src/`); left untouched to avoid scope creep. **Recommendation**: delete in a follow-up if no longer planned.

**Not verified live**: Compare Mode inference with GPT Luna + DeepSeek in a fresh conversation (request budget exhausted before running it). Existing compare conversation (4 models incl. DeepSeek/Mercury/MiMo) was used for layout verification only.

## 9. Visualization / rich response responsive results

- Long chat response at 320 (`8d37d5b0…`, DeepSeek with reasoning + visualization): page `docW = 320`, no element outside viewport except code text inside scrollable `pre` (expected localized scroll). `pre`/`.chat-table-wrap`/`.katex-display` overflow handled by existing CSS (`overflow-x: auto`).
- No page-wide horizontal overflow from code blocks/tables measured.
- Expanded viewer not exercised live in this pass (covered by G5.1).

## 10. Other responsive defects discovered

- Public pages at 320: `/pricing`, `/faq`, `/bantuan`, `/feedback`, `/settings` — no page-wide overflow; pricing cards stack cleanly; FAQ tabs wrap; screenshots reviewed.
- Landing at 320/390/768: starter cards stack 1 column, heading wraps, composer fits.
- No other reproducible responsive defects found in the audited pages within budget.

## 11. UI/UX and copywriting improvements

- No copy changes made (T1 owns plan/credit copy; G5.2 owns response copy).
- No redesign; existing tokens/radius/colors preserved.

## 12. Viewport verification matrix (updated after follow-up live pass)

| Viewport | Landing | Chat (Single AI) | Compare (fresh) | Pricing/FAQ/Help/Feedback/Settings | Light | Dark |
| --- | --- | --- | --- | --- | --- | --- |
| 320 | PASS | PASS (fresh GPT Luna, table + bullets; composer clearance fixed) | PASS (layout, existing conv) | PASS | PASS | — |
| 360 | PASS (measured) | — | — | — | PASS | — |
| 390 | PASS | PASS (fresh GPT Luna; table scrolls locally, no page overflow) | PASS (fresh GPT Luna + DeepSeek: 2 stacked cols, 358px each, docW 390) | — | PASS | PASS (real assistant response + table) |
| 430 | PASS (measured) | — | — | — | PASS | — |
| 768 | PASS | PASS (single-row toolbar, h=36) | PASS (fresh: 2 cols 520px, scroll region 1060/720, docW 768) | — | PASS | — |
| 820 | — | PASS (measured) | — | — | PASS | — |
| 844×390 (landscape) | — | PASS (no overlap, docW 844) | — | — | PASS | — |
| 1024×768 (landscape) | — | PASS (no overlap, docW 1024) | — | — | PASS | — |
| 1280 | — | — | PASS (fresh: 2 cols 520px, scroll 904/1060 — scroll region, docW 1280) | — | PASS | — |
| 1440 | — | PASS (measured) | PASS (fresh: 2 cols 522px equal, scroll 1064/1064 = no scroll, docW 1440) | — | PASS | — |

— = not exercised. Previous G5.1 verified 1536 desktop.

### Fresh-conversation inference results (follow-up pass, bounded)

- **Compare Mode** (`/chat/40cbf49e-b98f-4dcf-98f0-60f75bf458ea`, GPT 6 Luna + DeepSeek V4.1 Flash, prompt "Kenapa binary search lebih cepat daripada linear search?"): both columns completed independently (513 / 1744 chars), identities `GPT 6 Luna | OpenAI` and `DeepSeek V4.1 Flash | DeepSeek` visible, no page overflow at 390/768/1280/1440, composer usable and no overlap. At 768 the two 520 px columns sit in the horizontal scroll region (`scrollW 1060` vs `clientW 720`); at 1440 columns are equal (522 px) and no scroll is needed.
- **Single AI** (`/chat/e808ae62-f8a9-4ae5-ac06-38940bfcd470`, GPT 6 Luna, prompt "Jelaskan perbedaan React, Vue, dan Svelte menggunakan tabel dan bullet point."): 1 Markdown table rendered, 0 code blocks; table scrolls locally (320: 297 vs 252; 390: 459 vs 322) with no page overflow (docW 320/390); composer 2-row toolbar (h=74) intact, stop button was rendered in the send slot during streaming, then send restored; last message clears composer after CSS fix.
- **Expanded viewer on mobile** (existing diagram in `/chat/f76f7ccd-…`): dialog 374×828 inside 390×844, `Tutup` reachable, zoom controls present, closing preserves state (both `Perbesar` triggers still present), docW 390.
- **Dark mode at 390 with real response**: `html.dark`, body `rgb(25,25,25)`, prose/table text `rgb(233,233,231)`, readable; no page overflow.
- **Note (G5.2-owned, not changed)**: GPT Luna's compare answer included `\(...\)` math delimiters that rendered as raw text in the markdown renderer — flagged for G5.2, out of R1 scope.

### Additional defects found and fixed in follow-up pass

1. **Last message behind composer at <448 px**: the 2-row toolbar makes the composer ~170 px tall, but normal chat reserved only `pb-44` (176 px); measured overlap 53 px at 320. Fixed in `src/styles/app.css` with a `@media (max-width: 447px)` rule adding bottom margin to the last `.message-row-contain`. After fix: gap +11 px at 320, +50 px at 390.
2. **Table word-breaking compression at 320/390**: 4-column tables crushed to 74 px cells and broke words mid-word. Fixed in `src/styles/app.css` by giving `th`/`td` `min-width: 8.5em`, so the table scrolls locally inside `.chat-table-wrap` (page width unchanged).
3. **Premium model hint floating over messages below 448 px**: the hint sits below the composer inside the fixed bottom container and overlapped content when the toolbar wrapped. Hidden below 448 px (`hidden min-[448px]:block`), still shown on tablet/desktop.
## 13. Modified files

- `src/components/chat/Composer.tsx` — `@container` root, wrapping toolbar with order-based two-row layout, shrinkable secondary controls, action column; premium hint hidden below 448 px.
- `src/components/chat/ModelSelector.tsx` — shrinkable trigger, container-query compaction, viewport-capped popover, dvh max-height list.
- `src/components/chat/SkillSelector.tsx` — shrinkable trigger, container-query compaction, viewport-capped popover.
- `src/styles/app.css` — narrow-viewport composer clearance (`@media (max-width: 447px)`) and readable minimum width for table cells.
- `docs/r1-report.md` — this report.

Note: `biome check --write` normalized CRLF line endings in `ModelSelector.tsx`, so commit `11794fc` shows 567+/567- (line endings only + one width value). Functionally one line changed.

## 14. Validation commands and actual results

- `bun x tsc --noEmit` → only pre-existing/other-worker error in `src/lib/pricing/effective-plan.ts(69,74)` (T1-owned, not touched). No errors in R1 files.
- `bun x biome check src/components/chat/{Composer,ModelSelector,SkillSelector}.tsx` → 0 errors after formatting.
- `bun x vitest run` focused 9 suites (skill-selector, model-selector-trigger/semantics/grouping/search, composer-disabled, composer-draft-preservation, composer-artifact-mentions, compare-status) → **9 files / 39 tests passed**.
- Live DevTools measurements listed in §5–§8 and §12.
- Follow-up pass: `bun x biome check src/components/chat/Composer.tsx` → 0 errors; `bun x tsc --noEmit` → no errors in R1 files (only T1-owned `effective-plan.ts`); fresh inference measured live at 320/390/768/1280/1440 + 844×390 + 1024×768.

## 15. Atomic commit hashes

- `9d912a2` — `fix(composer): make toolbar wrap and reserve send/stop column on narrow viewports`
- `11794fc` — `fix(composer): widen compact model trigger so compare selection count fits`
- `01cbe3a` — `docs(r1): record responsive remediation report`
- `9e8ed2f` — `fix(responsive): reserve wrapped-toolbar clearance, keep table cells readable on mobile`
- `a1bf254` — `style(composer): format premium hint class`
- (follow-up) `docs(r1): close remaining responsive verification gaps`

## 16. Remaining limitations / BLOCKED

- **Real mobile keyboard** behavior not observable in DevTools emulation.
- **Landscape phone/tablet** verified at 844×390 and 1024×768 only; other orientations not exercised.
- `MobileCompareTabs.tsx` unused dead code left in place.
- Playwright launch timeout on this host prevented scripted regression; DevTools MCP used instead.
- `tsc` currently red due to T1-owned `effective-plan.ts`; not an R1 regression.
- GPT Luna `\(...\)` math delimiters render raw in Compare output — G5.2-owned markdown/math handling, reported not changed.

**Status summary**: Composer overlap root cause fixed and verified live (PASS); adaptive toolbar (PASS); model selector responsiveness (PASS); skill/tool accessibility (PASS); mobile composer incl. fresh GPT Luna response and dark mode (PASS, soft keyboard emulation PARTIAL); tablet + landscape (PASS); desktop regression (PASS); Compare Mode responsive layout with fresh GPT Luna + DeepSeek inference (PASS); expanded viewer on mobile (PASS); rich rendering/table overflow (PASS); public pages (PASS).