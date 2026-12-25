# G5 — Final Integration, Adaptive Visualization UX & Production Readiness Report

**Date**: 2026-12-25
**Branch**: `main`, base commit `1ad94e6`
**Implementation commits**: `a2c072c`, `81806b1`, `d7c735e`, `2f5b9a3`, `d03c082`
**Report commit**: this file

Status labels: **IMPLEMENTED**, **VERIFIED THROUGH FIXTURES**, **VERIFIED THROUGH ACTUAL MODEL INFERENCE**, **VERIFIED LOCALLY**, **PENDING OWNER VISUAL VERIFICATION**, **PENDING PRODUCTION VERIFICATION**, **NOT VERIFIED**, **FAILED**, **INTENTIONALLY DEFERRED**.

---

## 1. Previous phase readiness assessment

G1–G4 are complete at `1ad94e6`. Reviewed `AGENTS.md`, `DESIGN.md`, `docs/g1–g4-report.md`, `docs/generative-ui-architecture.md`, the G2–G4 engine, Compare Mode layout (`CompareGrid`, `ModelColumn`, `useCompareCardOverflow`, `CompareReadingMode`, `MobileCompareTabs`, `compare-card-width`), dialog/overlay primitives, capability selection, credit accounting, and Altare deployment files.

Findings addressed in G5:

- Presentation had no container-width policy beyond CSS container queries; complex diagrams/charts had no expanded viewer.
- Compare columns stretched to equal heights (`items-stretch`, `h-full`) and had no practical minimum width or comparison-region scroll.
- Capability selection trusted the unreliable gateway `capabilities.tools` flag; probe-verified tool callers were routed to plain Markdown.
- G3/G4 prompts duplicated intent/contract text in system guide and tool description.
- Previews had no virtual viewport; narrow columns could shrink desktop previews into unusable layouts.
- No G1–G4 blocker prevented G5. No engine rebuild or second registry was introduced.

## 2. Final Generative UI architecture

`text | ui | ui-fallback | visual | visual-fallback` response parts flow through one `AssistantContent` renderer in normal chat and Compare Mode. G3 `GenerativeUiSpec` (29 component types) and G4 `VisualizationSpec` (`svg`, `diagram`, `animation`) are validated by strict Zod schemas, streamed through one SSE contract, persisted in `generation_runs.content_parts`, and re-validated on hydration. `GENERATIVE_UI_REGISTRY` and the three-way `VISUAL_REGISTRY` are the only renderer registries.

G5 adds `ExpandableVisualization` + `presentation-context` + `VirtualViewport` + `presentation.ts` policy, and wraps both G3 and G4 parts without changing their specs or state ownership. See `docs/generative-ui-architecture.md`.

## 3. Final supported feature catalog

- **Markdown**: G1 headings, lists, tables, code, math, Mermaid (PRD), sanitized HTML.
- **G3 components**: Stack, Row, Grid, Container (with validated preview viewport), Divider, Spacer, Text, Heading, Caption, Label, Metric, Progress, Status, Button, Checkbox, Toggle, Input, NumericInput, Textarea, Select, RadioGroup, Slider, SegmentedControl, Tabs/Tab, Svg, Plot, Checklist, Quiz, Chart, Table.
- **G4 visualizations**: declarative SVG, flow/sequence/ER diagrams, bounded step animations, restricted-expression function plots, interactive G3 SVG.
- **G5 UX**: per-type compact reflow, expanded overlay viewer, virtual preview viewport, model identity in viewer, focus restoration, zoom for SVG/diagrams.
- **Intentionally absent**: sandboxed HTML previews (NO-GO), custom JS, new AI models.

## 4. Adaptive visualization presentation architecture

`getPresentationPolicy` (`src/lib/generative-ui/presentation.ts`) returns per-type `{mode, threshold, canExpand, zoomable, viewportSelectable, title, complexity}` from the measured wrapper width:

- **Inline**: natural full-width rendering.
- **Compact**: reflow only — G3 `Row` stacks (`flex-col`), `Grid` becomes one column, gaps/padding tighten, legends wrap, quiz options stack, tables scroll locally. No global CSS scale.
- **Expanded**: shared overlay viewer; the same React element is repositioned, not remounted.

`ExpandableVisualization` measures its wrapper with one `ResizeObserver`; a small contextual “Perbesar” text control appears only when `canExpand`. Simple checklists/paragraphs get no toolbar. Presentation changes never call the model.

## 5. Container-aware rendering strategy

- G3 roots use `@container`; Grid/Row width behavior uses container-query classes (`@sm:`, `@lg:`), so responsive behavior follows the component width, not the viewport.
- `ResizeObserver` is used only where dimensions are required: one for presentation policy, one in `ChartView` for accurate plot width, and one in `VirtualViewport` for proportional preview scaling.
- Preview `Container` children render inside a nested `@container` at the logical viewport width, so desktop previews keep their desktop composition.
- Compare policy thresholds are 480–720px by type, chosen against the 520px minimum Compare column: forms/calculators 560, quiz/table 520, chart 480, SVG 420–560 by complexity, diagram 640, animation 560, preview 720.

## 6. Normal chat presentation behavior

Normal chat keeps the existing full-width response. Simple visualizations render inline without cards or toolbars; interactive calculators/quizzes/charts/SVG/previews expose a subtle “Perbesar” control. Diagrams/animations can expand. The chat shell, composer, model selector, Markdown typography, and Elastic Wave are unchanged.

## 7. Compare Mode layout behavior

- Existing 2-column desktop grid is preserved for 2 models; 3 models use 2 columns with the third on the next row; 4 models use 2×2. **There is no 3/4-column side-by-side layout**, and none was added.
- Cards use natural independent heights (`items-start`, no `h-full`) up to the existing 640/680px max height; reading mode still reveals overflow.
- The comparison region is wrapped in `overflow-x-auto`; columns have a 520px practical minimum. No page-wide overflow; nav/composer do not scroll horizontally.
- Each model keeps independent parts, state, animation, SVG namespace, and error boundary. Interactions never synchronize across models.

## 8. Minimum column width and overflow decisions

`COMPARE_GRID_CLASS = 'grid grid-cols-1 md:grid-cols-[repeat(2,minmax(520px,1fr))] gap-4 md:gap-5 items-start'`. At the 1360px max container two 660px columns fit without scroll; at md widths the compare region scrolls horizontally instead of compressing below 520px. Tables/charts/diagrams keep localized scrolling where needed. Reading mode remains the vertical overflow affordance.

## 9. Visualization-specific presentation policies

| Type | Compact behavior | Expanded policy |
| --- | --- | --- |
| Markdown | Natural wrapping | Not applicable |
| Markdown/structured tables | Local horizontal scroll, sort/filter retained | Available for structured tables |
| Checklists | Inline, wrapping, natural height | Not forced |
| Quizzes | Stacked options, progress/feedback retained | Available; state preserved |
| Calculators/forms | Horizontal rows stack; results stay readable; controls never shrink | Available when inputs/derived values exist; state preserved |
| Charts | Responsive dimensions, wrapping legend | Always available; wider viewer re-measures |
| Custom SVG | Aspect preserved; scaled overview | Available for complex/compact SVG; bounded zoom |
| Diagrams | Scaled overview + local scroll; geometry preserved | Always available; zoom/pan in viewer |
| Animations | Controls remain usable; same instance | Available; step/playback preserved; no duplicate loop |
| UI previews | Logical viewport scaled proportionally; inert below 0.55 scale with expand hint | Available; desktop/tablet/mobile viewport selection; state preserved |

## 10. Expanded viewer implementation

`ExpandableVisualization.tsx` keeps the visualization in one React fiber tree and renders the expanded panel and backdrop through `createPortal` into a stable host element that is moved from the inline wrapper to `document.body` while expanded (the inline tree remains mounted, so state is preserved and animation loops are not duplicated). The portal is required because `.message-row-contain` uses `content-visibility: auto`, which implies layout/paint containment: a `position: fixed` descendant would otherwise be positioned relative to the message row and clipped in normal chat. Inline mode renders the panel inside the wrapper exactly as before, with `inlineHeight` reserved while expanded. Expanded panel: fixed overlay (`z-50`) on a body-level host, backdrop (`z-40`), hairline border with no heavy shadow, `role="dialog"`, `aria-modal` only while expanded, focus on open, Escape/backdrop close, Tab trap, body scroll lock, focus restoration to the inline control (kept mounted but `hidden`), and inline height reservation to prevent conversation scroll jumps. Contextual controls only: Tutup, Perbesar/Perkecil/Reset zoom for zoomable types, Desktop/Tablet/Mobile for previews, model identity text (`Dari <model>`), plus existing animation controls inside the same instance. No browser chrome, device frames, or separate tab. The portal host is created only after mount, so SSR renders the inline panel without touching `document`.

## 11. Interaction state preservation

Because the visualization tree is not remounted, quiz question/answers/feedback, checklist completion, calculator inputs/derived results, table filters, preview tabs, chart hover, and animation step/playback survive expand, close, viewport switch, and resize. Fixtures verify quiz, calculator, animation, and preview state; focus restoration; single animation control set while expanded; no duplicate timers.

## 12. Virtual viewport implementation

`Container` accepts validated `viewport: 'desktop' | 'tablet' | 'mobile' | {width, height}` (240–1920 × 200–4000). `VirtualViewport` renders children at the logical width in a nested `@container`, scales proportionally (`min(1, containerWidth/logicalWidth)`), clips overflow, preserves aspect ratio, and marks content `inert` below 0.55 scale with a “Gunakan Perbesar” hint. Expanded viewport buttons switch logical width without regeneration or state reset; closing resets to the intended viewport. No device frame. Fixture verifies desktop 1200px → mobile 390px with tab state preserved.

## 13. SVG and diagram presentation

SVG keeps its validated viewBox (2- or 4-number), `preserveAspectRatio`, namespace, and namespaced refs; `SvgCanvas` scales responsively with optional max height. Simple SVG stays inline; complex/compact SVG exposes expansion with 50–300% zoom. Diagrams keep their layout geometry and scroll locally at a readable minimum width; expanded view shows the same nodes/edges with zoom and pan via overflow. No fake screenshots or added data.

## 14. Multi-model animation lifecycle

Each animation owns its step/play state in its own instance. Expanding does not remount or restart; there is one timer per playing animation. `IntersectionObserver` pauses playback when offscreen; `prefers-reduced-motion` disables autoplay and transitions; historical animations do not autoplay unless the spec requests it. Compare columns do not synchronize playback. Fixtures verify step preservation and a single control set.

## 15. Actual model compatibility matrix

Registry evidence: 18 active models; 11 working (8 VERIFIED, 3 PARTIALLY VERIFIED); 7 environment-blocked (4 MISSING_CREDENTIAL, 1 provider-disabled, 1 PROVIDER_OUTAGE, 1 QUOTA). The 7 blocked models were not called and are never labeled unsupported.

| Model | Provider | Strategy (G5) | Markdown | Basic GenUI | Advanced viz | Verification | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `gh/gpt-4.1` | OpenAI | native-tools | Yes | Yes (G3 7/7 scenarios) | Flow/sequence/SVG valid; animation pre-hardening fail | Real inference G3/G4 | **VERIFIED** |
| `cx/gpt-6.2-sol` | OpenAI | native-tools (evidence) | Yes | Yes | Animation + mixed valid | Real inference G4 | **VERIFIED** |
| `cx/gpt-6.1-sol` | OpenAI | native-tools (evidence) | Yes | Yes | Interactive SVG, Plot, 38-component preview valid | Real inference G4 | **VERIFIED** |
| `gh/gpt-4o` | OpenAI | native-tools | Yes | Yes (G3 4/7) | G4 probes hit 429 | Real inference G3; G4 blocked | **PARTIALLY VERIFIED** |
| `gcli/grok-4.7` | xAI | native-tools (evidence) | Yes | Partial (G3 1/7) | Table valid; other G4 prompts text-only | Probe + real inference | **PARTIALLY VERIFIED** |
| `cx/gpt-6-luna`, `cx/gpt-6.1-terra`, `zro-prod/zro/deepseek-v4.1-flash`, `ic-prod/mercury-3`, `nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | OpenAI/DeepSeek/Inception/NVIDIA | native-tools (evidence) | Probe Yes | Not probed for GenUI | Not probed | Registry probe only | **NOT VERIFIED (GenUI)** |
| `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b` | NVIDIA | plain-markdown | Partial (truncates) | No | No | Probe | **FAILED for structured GenUI** |
| 7 environment-blocked models | multiple | n/a | n/a | n/a | n/a | Probe 401/404/429/503/timeout | **FAILED (environment-blocked)** |

No model is marked compatible from fixtures alone. No classifications, pricing, or entitlements changed.

## 16. Model generation strategies

`selectGenerativeUiStrategy` now uses probe evidence: failed/low → plain; weak lightning model → plain; `capabilities.tools` or probe-verified tool caller → native-tools; `structuredOutput` → structured-text; else plain. `resolveGenerativeUiStrategy` passes `routerModelId`. Structured-text receives fenced `zona-ui`/`zona-visual`; native receives both tools. Invalid/duplicate calls become one restrained fallback; no hidden repair requests; no automatic regeneration.

## 17. Unsupported model fallback behavior

Plain-markdown models receive no GenUI/visualization instructions or tools; they stream ordinary Markdown. Structured-text models get fenced guidance only. Malformed specs never leak raw JSON/SVG/HTML; valid Markdown and other parts remain. One model's failure does not affect other Compare columns.

## 18. System instruction and token overhead assessment

Deduplication in G5: removed the repeated intent map from `GENERATIVE_UI_TOOL_DESCRIPTION` and the repeated visual contract from the native visual guide. Measured current lengths (method: `String.length` of the actual strings; tokens **estimated** as chars/4, no tokenizer dependency):

- Plain Markdown system prompt: **3,816 chars** (~954 est. tokens).
- Native guide: 6,495 chars; UI tool description: 12,126 chars; visual tool description: 3,128 chars; native + both tool descriptions: **21,749 chars** (~5,438 est. tokens).
- Structured-text system prompt (fenced contracts included): 20,922 chars (~5,231 est. tokens).
- **Measured** G3 probe usage for `gh/gpt-4.1` calculator: 11,439 input tokens (includes system prompt, tool schemas, user message, and tool result; not isolated overhead).

Ordinary plain-markdown prompts contain no `render_zona_ui`, `render_zona_visual`, or advanced-visualization sections. Artifact skills receive neither guide.

## 19. Streaming lifecycle verification

G1–G4 fixtures cover: one Elastic Wave until first renderable content; heartbeat/metadata does not remove it; ordered text/UI/visual parts; no raw JSON/SVG flash; stable keys/no remount on text deltas; cancellation/failure stops indicators; per-model isolation. G4 real inference confirmed ordered `text → animation → text → Chart → text → Quiz → text`. G5 adds no loading animation for expansion/resize and preserves the same part pipeline. **VERIFIED THROUGH FIXTURES**; visual smoothness is **PENDING OWNER VISUAL VERIFICATION**.

## 20. Conversation history compatibility

`content_parts` is validated on hydration; unsupported versions/malformed parts fall back to raw content. Pre-G1 Markdown, G1 rich Markdown, G2/G3 UI, and G4 visual parts coexist. Expanded view is viewing state only; no second persisted spec; no animation frames/resize/interaction writes. Interaction state resets to initial spec on refresh. Fixtures cover restoration and legacy messages. **VERIFIED THROUGH FIXTURES**; production data migration remains **PENDING PRODUCTION VERIFICATION**.

## 21. Existing functionality regression results

Full suite (below) passes all GenUI, Markdown, streaming, hydration, compare-card, auth-page, and integration suites except known pre-existing failures and one load-sensitive `compare.test.ts` (14/14 passes in isolation). No changes to auth, entitlements, credits, pricing, payments, model selection, composer, deletion, feedback, or copy paths. **VERIFIED LOCALLY**.

## 22. Credit accounting verification

Structured generation uses the same `streamText` call and settlement path; tool calls are part of the single request (`stopWhen` steps), so usage/credit attribution is unchanged. Compare uses per-generation costs. Expand/resize/zoom/viewport/playback are local React state only — no inference request, no credit deduction. No retries beyond `maxRetries: 0`; malformed specs do not trigger additional billable calls. Upstream usage metadata can omit cached/reasoning detail depending on provider; no values are fabricated. **VERIFIED LOCALLY** by code review and unchanged tests; live credit reconciliation is **NOT VERIFIED**.

## 23. Security findings and resolutions

Reviewed G1–G5 boundaries with bounded fixtures:

- Markdown sanitization (`rehype-sanitize`), strict Zod specs, forbidden-key scan, action allowlist, type-checked state bindings, cycle/depth/node-limited calc, validated chart/table/quiz datasets, declarative SVG allowlist/refs/paint validation, diagram refs, animation target/duration limits, viewport bounds (240–1920 × 200–4000), zoom bounds (50–300%), inert scaled previews, focus-trapped viewer.
- No AI JS, HTML injection, iframe, cookies/tokens, unrelated state, network, account/credit/payment/admin actions, or preview escape. CSP/Cloudflare/security headers unchanged.
- New G5 code uses no `eval`, raw HTML, URL loading, or unchecked casts (`compactLayoutProps` cast removed; presentation uses runtime narrowing).
- Sandboxed HTML remains **NO-GO / INTENTIONALLY DEFERRED**.
- Expanded viewer clipping fix: `.message-row-contain` (`content-visibility: auto` → layout/paint containment) made fixed descendants relative to and clipped by the message row in normal chat. The expanded panel/backdrop now portal into a stable body-level host; a regression test renders inside `.message-row-contain`, asserts the dialog is not a descendant and its parent chain reaches `document.body`, and confirms quiz state survives open → interact → close → reopen. The panel uses a hairline border, not `shadow-lg`.
- Residual: none known for G1–G5 scope. **VERIFIED THROUGH FIXTURES + CODE REVIEW**.

## 24. Performance findings and optimizations

- G5 adds one wrapper observer per visualization; charts and virtual previews add one dimension observer only where required. No redundant global resize listeners.
- Expanded viewer reuses the same instance (no duplicate animation loops or re-renders from remount).
- Animations pause offscreen and disable autoplay/transitions under reduced motion.
- No new heavy dependencies; G4/G5 modules are small React/SVG code. Lazy-loading was evaluated but not applied because the measured delta is <1% and lazy fallbacks would add remount/layout-shift risk; text-only chats do not execute visualization renderers or create observers.
- Runtime CPU/memory/latency is **NOT VERIFIED** (no browser profiling). Bundle numbers are measured (section 25).

## 25. Dependency and bundle-size impact

No dependency added or removed in G1–G5 (KaTeX/Mermaid were already in the G1 stack; Mermaid remains code-split and is not used by GenUI). Measured production build:

- G3 baseline: client JS 5,192,650 B / 190 files; CSS 107,808 B.
- G4: 5,234,971 B; CSS 111,571 B.
- G5: **5,244,652 B / 190 files** (+9,681 B raw vs G4, ~0.18%); conversation chunk ~936 → ~945 KB; CSS **112,049 B** (+478 B).
- Mermaid-related chunks: 42 files / 2,279,366 B raw, unchanged and unused by GenUI.

## 26. Altare deployment implications

Inspected `Dockerfile`, `deploy/*`, `docs/deployment/altare.md`. No new servers, workers, Chromium, rendering services, AI models, paid services, env vars, or database services. Rendering is browser-side. Migration `0026_old_prima.sql` (nullable `generation_runs.content_parts`) is additive and applied by the existing deploy migration step (`deploy/database.ts`); G3–G5 add no migrations. Existing image workflow/build commands are unchanged; no infra/CSP/Cloudflare/9Router/Altare files were modified. Image size was not re-measured in G5; production deployment has not occurred. **PENDING PRODUCTION VERIFICATION**.

## 27. Accessibility considerations

- Expanded viewer: `role="dialog"`, `aria-modal`, focus on open, focus restoration, Escape, backdrop close, Tab trap, body scroll lock, labelled close/zoom/viewport buttons, model identity.
- Inline panels use `role="group"` with a title label; inline expand control is a real button.
- Quiz uses native inputs with text “Benar/Salah” plus color; tables use `<th scope>`/`aria-sort`; charts/SVG/diagrams use `role="img"`/`aria-label` and hidden data tables where present; animation step label is `aria-live="polite"` (not per frame).
- Reduced motion disables autoplay/transitions; preview `inert` prevents unusably small interaction; zoom/pan are keyboard-accessible buttons; focus rings use existing Notion tokens.
- Contrast, visual spacing, and narrow-screen viewer feel remain **PENDING OWNER VISUAL VERIFICATION**.

## 28. Acceptance scenario results

| Scenario | Result | Evidence |
| --- | --- | --- |
| A Ordinary conversation | **VERIFIED THROUGH FIXTURES**; G3/G4 real inference | Plain prompt stays one text part; no visualization instructions for plain strategy. |
| B Rich Markdown | **VERIFIED LOCALLY** (G1 suites) | Markdown/KaTeX/GFM tests unchanged. |
| C Checklist | **FIXTURE + INFERENCE** (G3) | Progress/reset/copy; real checklist spec. |
| D Quiz | **FIXTURE + INFERENCE** (G3) | 5-question scoring/navigation; real quiz spec. |
| E Calculator | **FIXTURE + INFERENCE** (G3) | Immediate derived results; real calculator spec. |
| F Chart | **FIXTURE + INFERENCE** (G3/G4) | Real data/labels/tooltips; real chart spec. |
| G Structured table | **FIXTURE + INFERENCE** (G3/G4) | Sorting/filtering/summary; real table spec. |
| H Custom SVG | **FIXTURE + INFERENCE** (G4) | Interactive triangle with controls; real `Svg` spec. |
| I Technical diagram | **FIXTURE + INFERENCE** (G4) | Flow architecture; real 5-node/8-edge diagram. |
| J Animation | **FIXTURE + INFERENCE** (G4) | Binary-search array; real 67-element/3-step animation. |
| K UI preview | **FIXTURE + INFERENCE** (G4) | Landing/settings preview; real 38-component preview. |
| L Mixed content | **FIXTURE + INFERENCE** (G4) | Real text → animation → Chart → Quiz order. |
| M Two-model comparison | **VERIFIED THROUGH FIXTURES** | Compare isolation tests; 2-column layout. |
| N Three-model comparison | **VERIFIED THROUGH FIXTURES** | 3 models use 2-column grid + next row; 520px min; region scroll. |
| O Four-model comparison | **VERIFIED THROUGH FIXTURES** | 4 models use existing 2×2 grid; no 4-column support added. |
| P Expanded diagram | **VERIFIED THROUGH FIXTURES** | Dialog opens without resizing columns; close restores focus/scroll reservation. |
| Q Expanded quiz state | **VERIFIED THROUGH FIXTURES** | Answer + feedback preserved across expand/close. |
| R Expanded calculator state | **VERIFIED THROUGH FIXTURES** | Input/derived value preserved; no fetch/inference. |
| S Expanded animation state | **VERIFIED THROUGH FIXTURES** | Step preserved; single control set; no duplicate loop. |
| T Desktop preview in Compare | **VERIFIED THROUGH FIXTURES** | Desktop 1200px logical viewport scaled/inert; same instance expands. |
| U Preview viewport selection | **VERIFIED THROUGH FIXTURES** | Desktop → mobile without regeneration or tab reset. |
| V Concurrent streaming + interaction | **VERIFIED THROUGH FIXTURES** (existing compare streaming suites) | Independent generation updates/state; no cross-model sync. |
| W Unsupported model | **VERIFIED THROUGH FIXTURES + probe** | Plain Markdown path; lightning model forced plain. |
| X Conversation restoration | **VERIFIED THROUGH FIXTURES** (G2–G4) | Persisted parts restore; unsupported versions fall back. |
| Y Cancellation/malformed output | **VERIFIED THROUGH FIXTURES + inference** | Fallbacks preserve Markdown; no infinite loading/raw leak. |

Visual scenarios (P–U especially) remain **PENDING OWNER VISUAL VERIFICATION**; no browser QA/screenshots were performed. G5 adaptive/viewer behavior is **VERIFIED THROUGH FIXTURES**; no new G5-specific real inference was run (G3/G4 inference evidence is reused; viewport metadata generation by models is **NOT VERIFIED**).

## 29. Modified files

New:

- `src/lib/generative-ui/presentation.ts`
- `src/components/chat/generative-ui/{presentation-context.tsx,VirtualViewport.tsx,ExpandableVisualization.tsx}`
- `tests/unit/generative-ui-g5.test.tsx`
- `docs/generative-ui-architecture.md`
- `docs/g5-report.md`

Changed:

- `src/lib/generative-ui/{schema,catalog,prompt,visual-prompt,capability}.ts`
- `src/server/generative-ui.ts`
- `src/lib/chat/compare-card-width.ts`
- `src/components/chat/{CompareGrid,ModelColumn,MessageList,AssistantContent}.tsx`
- `src/components/chat/generative-ui/{GenerativeUiPart,registry}.tsx`
- `src/components/chat/generative-ui/visual/VisualizationPart.tsx`
- `tests/unit/{compare-card-width.test.ts,compare-card-layout.test.tsx}`

Not changed: composer, model selector, Elastic Wave, Markdown renderer, MermaidBlock, pricing/credits, Mayar, 9Router, Cloudflare, Altare, CSP, DB schema/migrations. `docs/prompts/*` and `docs/model-capability-probe.*` remain director-owned and uncommitted.

## 30. Removed dependencies and obsolete code

No dependencies removed or added. Cleanup: removed unchecked casts in presentation/compact helpers, removed duplicated prompt sections, no debug logs or temporary scripts remain. Existing G1–G4 rendering paths remain the only paths.

## 31. Validation commands and actual results

```text
$ bun x tsc --noEmit
(no output, exit 0)

$ bun x biome check ./src
Checked 324 files in 2s. No fixes applied.
Found 4 warnings.
```

The 4 warnings are the pre-existing `!important` reduced-motion declarations.

```text
$ bun run build
✓ built (nitro success; 195 modules bundled)
```

Focused:

```text
$ bun x vitest run tests/unit/generative-ui.test.tsx tests/unit/generative-ui-g3.test.tsx \
    tests/unit/generative-ui-g4.test.tsx tests/unit/generative-ui-g5.test.tsx \
    tests/unit/system-prompt.test.ts tests/unit/conversation-hydration.test.ts \
    tests/unit/compare-card-width.test.ts tests/unit/compare-card-layout.test.tsx
Test Files  8 passed (8)
     Tests  166 passed (166)
```

Full suite:

```text
$ bun x vitest run
Test Files  5 failed | 203 passed | 7 skipped (215)
     Tests  8 failed | 1657 passed | 72 skipped (1737)
  Duration  474.50s
```

Failures: known `extract.test.ts` (1), `p3-cutover.test.ts` (1), `auth-pages.test.tsx` (2), `payments-core.test.ts` (3); plus load-sensitive `compare.test.ts` (1). Isolation check:

```text
$ bun x vitest run tests/integration/compare.test.ts
Test Files  1 passed (1)
     Tests  14 passed (14)
```

No G5 test failed. `admin-pagination-db`/`artifact-compare` passed in this run.

## 32. Atomic commit hashes

| Commit | Message |
| --- | --- |
| `a2c072c` | `feat(generative-ui): add adaptive presentation, expanded viewer, and virtual viewport` |
| `81806b1` | `feat(chat): keep readable compare columns and natural response heights` |
| `d7c735e` | `feat(generative-ui): select strategies from probe evidence and finalize adaptive policies` |
| `2f5b9a3` | `test(generative-ui): cover adaptive presentation, viewer state, viewport, and capability evidence` |
| `d03c082` | `docs(generative-ui): document final architecture and extension points` |
| docs commit | `docs(g5): consolidate G1-G5 completion and production readiness` (this report) |

## 33. Remaining limitations

- No G5-specific real inference for preview viewport metadata; model-emitted `viewport` is not yet inference-verified.
- Model coverage is sampled; 7 registry models remain environment-blocked; `gh/gpt-4o` G4 probes were rate-limited.
- Expanded viewer is an overlay panel, not a separate route; no fullscreen/export/SVG download or playback-speed control.
- Diagram layout is layered/sequence/ER; dense graphs may cross edges. SVG is declarative without filters/masks/textPath.
- Animation interpolation uses CSS transitions for color/opacity and discrete step transforms.
- Virtual preview height is content-measured; very tall previews rely on the viewer scroll.
- Runtime performance/memory is not profiled.
- Visual quality/contrast/spacing/narrow-screen viewer feel is pending owner verification.
- Production deployment and live credit reconciliation are not verified.

## 34. Owner-side manual verification instructions

Run in normal chat, then Compare Mode with two tool-capable models:

1. Ask a plain question; confirm Markdown only, no visualization controls or extra loading.
2. Ask for a discount calculator and quiz; confirm compact reflow in a narrow column, stacked inputs/options, and “Perbesar”.
3. Answer two quiz questions, open Perbesar, confirm the same question/answers/score; close and confirm state and focus return to Perbesar.
4. Change calculator inputs, expand, confirm identical values/results; close; no new AI request.
5. Advance a binary-search animation, expand, confirm same step and one set of controls; close; confirm no restart.
6. Open an architecture diagram in the viewer; zoom in/out/reset; close; confirm other columns did not resize and conversation scroll is preserved.
7. Open a desktop SaaS preview in a narrow Compare column; confirm it scales without reflowing to mobile, then use Mobile/Tablet/Desktop in the viewer; confirm tab state survives.
8. In Compare Mode with 2/3/4 models, confirm 520px minimum columns, horizontal comparison-region scroll, natural independent heights, no page-wide overflow, and no cross-model state.
9. Toggle light/dark and reduced motion; confirm viewer contrast, focus ring, Escape/backdrop close, and animation autoplay suppression.
10. Refresh/reopen a conversation with UI/visual parts; confirm ordering and initial state restore; no duplicate visualizations.
11. Interact with one column while another is streaming; confirm the streaming column continues independently.
12. Confirm the Elastic Wave remains the only loading indicator.
13. Verify the expanded viewer overlays correctly inside normal chat (not just Compare Mode): open a visualization from a normal assistant message and confirm the panel covers the viewport rather than being clipped to the message row.

## 35. Deployment prerequisites

- Build with existing commands: `bun install --frozen-lockfile`, `bun x tsc --noEmit`, `bun x biome check ./src`, `bun run build` (CI workflow already runs tests/build).
- No new environment variables.
- Migration: `0026_old_prima.sql` (nullable `generation_runs.content_parts`) must be applied; the existing deploy migration step (`deploy/database.ts`) applies it. No G3–G5 migrations.
- No new runtime services/workers/Chromium/paid APIs; browser-side rendering only.
- Altare image size/startup unchanged by G5 (no new deps); existing 2 GiB image guard applies.
- No CSP/Cloudflare/9Router/Altare changes; deployment remains owner-controlled.

## 36. Rollback considerations

- Redeploy the previous image digest (existing rollback path in `docs/deployment/altare.md`).
- `content_parts` is nullable and additive; old code ignores it. No destructive rollback migration is required.
- If needed, new visual parts are ignored by older clients only after code rollback; stored rows remain valid JSONB.
- No feature flag was added; rollback is image-level.

## 37. Final production readiness assessment

Separate decisions:

| Area | Decision | Basis |
| --- | --- | --- |
| Implementation completeness | **PASS** | G1–G5 features implemented; strict TS, lint, build, focused tests pass. |
| Adaptive visualization UX implementation | **PASS** | Policies, compact reflow, virtual viewport, viewer, state preservation, focus/escape/zoom implemented and fixture-verified. Visual quality **PENDING OWNER VISUAL VERIFICATION**. |
| Compare Mode integration readiness | **PASS** | 520px min columns, region scroll, natural heights, per-model isolation, 2/3/4 behavior verified by fixtures. |
| Security readiness | **PASS** | Allowlists/limits/boundaries reviewed; no known blockers; sandboxed HTML NO-GO; CSP unchanged. |
| Local integration readiness | **PASS** | Full local suite passes except known pre-existing failures and isolated load flake; build/typecheck/lint clean. |
| Production deployment readiness | **PARTIAL** | Code/build ready and migration additive, but deployment, production verification, owner visual QA, and live credit reconciliation have not occurred. |

**Overall**: G5 implementation **PASS**; production deployment remains **PARTIAL / PENDING PRODUCTION VERIFICATION**. No G6 was created.
",