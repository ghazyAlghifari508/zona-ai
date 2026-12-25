# G3 — Interactive Components & Composable UI Report

**Date**: 2026-12-25
**Branch**: `main`, base commit `0905ed2`
**Decision**: **PASS** for the G3 implementation, fixtures, security boundaries, and the verified model path. Model coverage beyond the sampled registry models remains **PARTIAL / NOT VERIFIED**. Owner-side visual verification is still required.

Classifications used in this report:

- **IMPLEMENTED** — source-level implementation, typechecked and linted.
- **FIXTURE-VERIFIED** — deterministic unit/integration test.
- **INFERENCE-VERIFIED** — bounded request against the real 9Router gateway using the G3 tool, prompt, schema, and SSE path.
- **PENDING OWNER VISUAL** — light/dark appearance, spacing, and interaction feel.
- **NOT VERIFIED** — no evidence in this environment.
- **FAILED** — attempted and did not complete; classified, not labeled "unsupported".

---

## 1. G2 readiness assessment

G2 is complete at `0905ed2`. Read before coding: `AGENTS.md`, `DESIGN.md`, `docs/g1-report.md`, `docs/g2-report.md`, and the rewritten `docs/model-capability-probe.md`.

Verified in the working tree before extending:

- `src/lib/generative-ui/schema.ts` — versioned spec, strict Zod objects, forbidden-key scan, semantic validation, limits.
- `catalog.ts`, `state.ts`, `parts.ts`, `parts-state.ts`, `sse.ts`, `tool.ts`, `prompt.ts`, `capability.ts`, `ai-content.ts`.
- `src/components/chat/generative-ui/{registry,GenerativeUiPart}.tsx` and `AssistantContent.tsx`.
- `generation_runs.content_parts` persistence, hydration fallback, Compare Mode isolation.
- The approved A2 Elastic Wave in `TypingDots.tsx` / `.elastic-dots` was not touched.

No G2 blocker was found. The G2 engine was extended in place: one schema, one catalog, one registry, one state boundary, one SSE contract. No second registry, framework, or persistence shape was introduced.

## 2. Final component catalog

29 component types, all validated by the same `generativeUiNodeSchema` and rendered by `GENERATIVE_UI_REGISTRY`:

| Group | Types |
| --- | --- |
| Layout | `Stack`, `Row`, `Grid`, `Container`, `Divider`, `Spacer` |
| Text | `Text`, `Heading`, `Caption`, `Label` |
| Presentation | `Metric`, `Progress`, `Status` |
| Controls | `Button`, `Checkbox`, `Toggle`, `Input`, `NumericInput`, `Textarea`, `Select`, `RadioGroup`, `Slider`, `SegmentedControl`, `Tabs`, `Tab` |
| Specialized | `Checklist`, `Quiz`, `Chart`, `Table` |

Every entry in `GENERATIVE_UI_CATALOG` has a matching registry entry; a unit test asserts the two key sets stay in lockstep. The catalog remains the single source for the prompt and tool description.

## 3. Composable layout architecture

- Layout props are constrained tokens, not CSS: `gap` (`xs|sm|md|lg`), `align`, `justify`, `width` (`auto|full|half|third|two-thirds|quarter`), `padding` (`none|sm|md`), `border` (boolean), `background` (`surface|paper|muted|success|warning|danger|info`).
- `Grid` supports 1–4 columns and collapses with **container queries** (`@container` on the part root, `@sm:`/`@lg:` variants), so responsiveness follows the component width inside narrow Compare Mode columns rather than the viewport.
- `Container` is the only default-bordered/surface element; `Stack`, `Row`, and `Grid` are flat by default. Nothing forces a card.
- Text supports `tone`, semantic `color`, `emphasis`, `align`, and `size`. Semantic colors map to existing design tokens plus new `success-soft`, `success-strong`, and `danger-strong` tokens in `app.css`.
- `Metric`, `Progress`, and `Status` are flat presentation primitives with tabular numerals, restrained 1.5px progress tracks, and text plus color (never color alone).

No arbitrary CSS, className, style, URL, or HTML can enter through the schema. The renderer owns every class string.

## 4. Interactive control implementations

- **Button** — allowlisted actions (`setState`, `toggleState`, `resetState`, `copyText`), optional `disabled` condition, copy feedback.
- **Checkbox / Toggle** — boolean bindings, native checkbox semantics or `role="switch"` with `aria-checked`.
- **Input / Textarea** — string bindings, `required` validation, `aria-invalid`, restrained error text, disabled condition.
- **NumericInput** — number binding with local draft text. Empty, non-numeric, and out-of-range drafts never dispatch; the last valid state survives, the control shows a specific message, and blur restores the last valid number. No NaN or Infinity can enter state.
- **Select / RadioGroup / SegmentedControl** — string bindings, unique option values, native keyboard behavior (segmented control uses pressed buttons and a labelled fieldset).
- **Slider** — number binding, validated `min < max`, positive `step`, clamped rendering, live value readout.
- **Tabs / Tab** — `Tabs` is a container whose direct children are `Tab` panels; the active tab value is a string state key. Arrow/Home/End keyboard navigation, `role="tablist"`, `role="tab"`, `role="tabpanel"`, `aria-selected`, and focus transfer are implemented. Visible tabs are filtered by the same visibility conditions as other nodes.
- All controls accept a `disabled` condition and use the existing Notion focus outline tokens. Narrow columns rely on wrapping rows and container-query grids.

## 5. Safe calculation and derived state engine

`src/lib/generative-ui/calc.ts` is a pure, reusable evaluator. No `eval`, `new Function`, dynamic import, or generated JavaScript exists anywhere in the path.

Expression nodes (validated by Zod, discriminated union, strict objects):

- `literal`, `ref`
- `binary` (`add`, `sub`, `mul`, `div`, `mod`, `min`, `max`, `pow`)
- `round` (0–4 digits), `abs`, `percent` (value percent of)
- `compare` (`eq`, `neq`, `gt`, `gte`, `lt`, `lte`)
- `logical` (`and`, `or`), `not`, `conditional` (`condition`/`consequent`/`alternate`)
- `aggregate` (`sum`, `avg`, `min`, `max`, `count`)
- `format` (`number`, `currency` IDR/USD, `percent`, locale `id-ID`/`en-US`, 0–4 digits)

Semantics and safety:

- Arithmetic requires finite numeric values; numeric strings are coerced, empty/non-numeric strings fail as `invalid-number` (never silently zero).
- Division and modulo by zero return `division-by-zero`; non-finite results return `non-finite`; exponents above 12 return `invalid-operation`.
- Missing references return `missing-ref`; missing derived values resolve to `—` at the text layer.
- Derived values are declared once in the top-level `derived` map and evaluated locally on every state change. Dependencies are resolved recursively with memoization and cycle detection.
- Static validation rejects unknown refs, state/derived key conflicts, cycles, depth > 12, > 60 nodes per expression, and > 300 total expression nodes. Runtime evaluation also enforces a node budget.
- Limits: 12 derived keys, 6 logical operands, 12 aggregate operands, 4 rounding digits.

The evaluator is exported independently of React, so G4 can bind `evaluateCalcExpression`/`evaluateCalcDerived` to SVG props or animation steps without reimplementing math.

## 6. Checklist implementation

`Checklist` is one specialized leaf component with validated items (unique ids, label ≤ 300 chars, optional description ≤ 500 chars), up to 30 items.

- Independent completion state inside the part boundary; checking updates the count and progress bar immediately.
- Optional progress (`showProgress`), reset, copy (Markdown checkbox lines), and caption.
- Completed labels use restrained strikethrough with muted text; no card nesting, no decorative icons, no AI call.
- State is session-only and resets to the initial spec after refresh, consistent with G2.

Pure helpers (`checklist.ts`) cover toggling, counting, and copy text and are unit-tested.

## 7. Quiz implementation

`Quiz` is one specialized leaf component. Validated per question: unique question ids, 2–6 options, unique option ids, correct-answer references, and consistent scoring rules (`truefalse` exactly 2 options and 1 correct; `single` 1 correct; `multi` at least 1 and fewer than all). Limits: 20 questions.

- Single, multi, and true/false questions; previous/next navigation; progress by checked questions.
- `reveal: onSelect` checks single/true-false on selection and requires an explicit check for multi; `reveal: onSubmit` never reveals before the check button.
- Feedback uses meaningful success/danger surfaces **plus** the words “Benar”/“Salah”, so color is not the only signal.
- Explanations appear only after checking. Final score is `correct/total` and percent, with a per-question review and restart.
- Scoring is set equality (order-independent, no partial credit) and runs locally in `quiz.ts`. No inference request evaluates answers.
- The spec’s correct answers are never rendered before checking.

## 8. Calculator and simulation capabilities

No per-topic calculator components exist. Calculators are composed from `NumericInput`, `Slider`, `Select`, `RadioGroup`, `SegmentedControl`, `Toggle`, `Metric`, `Progress`, `Text`, `Status`, `Chart`, and `derived` expressions.

Verified by fixture:

- Discount calculator (`price`, `discount` → `saving`, `final`, formatted currency).
- Percentage, unit conversion, storage, pricing, and credit-usage calculators use the same arithmetic, conditional, and formatting nodes.
- Derived values recompute synchronously with zero inference; conditional controls use `visible`/`disabled`; results are formatted locally.
- No financial transaction, account change, or infrastructure operation is possible: actions only mutate local spec state.

## 9. Chart implementation and library decision

**Decision: extend the existing hand-rolled SVG foundation; Recharts was not installed.**

Evidence:

- The repo has no charting dependency. `src/components/admin/AdminActivityChart.tsx` + `src/lib/admin/activity-series.ts` already provide responsive measurement, axis scaling, label stepping, and tooltip alignment.
- Recharts current API was checked through Context7 (v3 `ResponsiveContainer`, `connectNulls`, null-gap behavior, pie/scatter props). Recharts 3.11.3, bundled with only the components G3 needs (bar, hbar via layout, line, area, pie, scatter, tooltip, legend, axes), measured **601,638 B minified / 171,034 B gzip** in an isolated Bun browser build. It would require a lazy chunk plus styling overrides to remove default animation/gradients and to match the Notion tokens.
- G3 needs six chart kinds, null gaps, real-value tooltips, legends, responsive sizing, semantic colors, light/dark, and narrow Compare columns. The SVG foundation covers these in ~700 lines with **0 new dependencies**, CSS variables for light/dark, and exact control over missing values.

Implemented (`chart.ts` + `ChartView.tsx`):

- `bar`, `hbar`, `line`, `area`, `pie`/`donut`, `scatter`.
- Validated datasets: 1–30 categories, 1–4 series, aligned values, finite numbers or `null`; pie 1–12 non-negative slices with a positive total; scatter ≤ 80 points; unique categories/series/slice labels.
- `null` breaks lines and areas and omits bars; it is never converted to zero. Tooltips show `—` for missing values.
- Nice axis ticks, label stepping to avoid overlap, x/y labels, legend, units, and `number|compact|currency|percent` formatting (id-ID).
- Tooltips show actual underlying values; a visually hidden data table mirrors every dataset for assistive technology.
- Caption is used to mark illustrative data (`Data ilustratif.` in fixtures and prompt guidance).
- Responsive via `ResizeObserver`; colors resolve from CSS variables so light/dark switch without re-render logic. No gradients, 3D, or decorative backgrounds.

## 10. Structured table functionality

`Table` is separate from G1 Markdown tables; Markdown tables remain untouched.

- Typed columns: text/number/currency/percent, optional per-column `currency` (IDR/USD), alignment, sortable, filterable, summary.
- Rows are arrays aligned to columns; validated 1–8 columns, 1–40 rows, cell strings ≤ 160 chars, finite numbers or `null`.
- Sorting is stable and numeric-aware, with `null` last; filtering is case-insensitive across non-excluded columns.
- Optional row selection (per row and select-all for visible rows), horizontal scrolling, visible-row count, summary footer (`sum|avg|min|max|count`), and TSV copy (selected rows when a selection exists).
- Semantic `<table>`, `<caption>` (screen-reader), `<th scope="col">`, `aria-sort`; no data-grid dependency.

## 11. Form and conditional interaction support

Forms are compositions of the allowlisted controls, `visible`/`disabled` conditions, derived results, `Status`, and `Button` actions.

- Local submission uses `setState` (for example `submitted: true`) and conditional result summaries.
- Validation is local: required text, numeric range/step, option consistency, and disabled conditions.
- No network request, password/API-key/payment collection, account write, backend call, or admin action is representable in the schema. A fixture asserts `fetch` is never called while interacting with a preview.
- A “continue conversation” action was deliberately **not** added. No action can submit a user message, so hidden or value-change-triggered messages are impossible in G3. This is documented as a limitation, not a silent omission.
- Actions never run on value change; only explicit button clicks dispatch.

## 12. Declarative UI preview capabilities

Previews are composed from trusted primitives: `Container` backgrounds/borders, text hierarchy, `Grid`/`Row`/`Stack`, `Tabs`, `Table`, `Metric`, `Chart`, `Divider`, `Button`, inputs, and conditional content.

- Fixture-verified: a SaaS billing preview with tabs, metrics, a usage table, a local “simulate save” button, and an illustrative caption.
- Previews cannot modify real ZonaLLM settings or accounts; they only mutate spec-local state.
- No iframe, HTML, arbitrary CSS, custom SVG, Mermaid-in-GenUI, or generated JavaScript. Those remain G4.
- Prompt guidance requires a caption such as “Pratinjau ilustratif — bukan antarmuka ZonaLLM sebenarnya.” when confusion is possible.

## 13. AI generation strategy

- Capability selection is unchanged from G2 (`native-tools` → `structured-text` → `plain-markdown`), gated by the existing catalog evidence. Ordinary chat models still receive plain Markdown only.
- The prompt adds a compact intent map: explanation → Markdown; comparison → Markdown table; trend/distribution → chart; adjustable calculation → inputs/sliders/selects + derived + Metric/Progress; learning → quiz; tracking → checklist; interface design → preview.
- Models are told to combine types in one spec (the credit/discount simulator example) and to keep compositions flat.
- The contract documents every component, prop nesting, state types, visibility/disabled, actions, expression grammar, chart nulls, quiz rules, table alignment, limits, and safety rules.
- Native tools use the existing `render_zona_ui` tool, `stopWhen: isStepCount(4)`, `maxRetries: 0`. The prompt allows at most three components per response and forbids repeating a component.
- The tool reader accepts both `{ spec: … }` and a bare spec envelope. This is a deterministic envelope-shape tolerance, not a repair request: the spec itself is still fully validated. No second inference request is made for malformed specs.
- Invalid or duplicate specs become one restrained `ui-fallback` part; surrounding Markdown remains. There are no hidden repair retries and no additional billable requests.

## 14. Actual model compatibility findings

### Registry evidence (from the rewritten `docs/model-capability-probe.md`)

- ZonaLLM has **18 active models** (44 catalog rows: 18 active, 24 retired, 2 inactive).
- **11 of 18 work**; all 11 returned native `tool_calls` and accepted `json_schema` strict structured output.
- **7 of 18 are non-usable today** and are **environment-blocked**, not unsupported: 4 × MISSING_CREDENTIAL (`ag/gemini-3.8-flash-high`, `auto`, `cc/claude-opus-5-5`, `cc/claude-sonnet-5-5`), 1 × provider-disabled (`cor-prod/deepseek-v4-1-flash-1017`), 1 × PROVIDER_OUTAGE/timeout (`nvidia/minimaxai/minimax-m3.1-flash`), 1 × QUOTA (`tokenharbor/mimo-v2.6-flash:free`).
- `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b` is the one genuinely weak working model: it truncates to a thinking dump and does not produce clean schema output. Keep it on plain Markdown.
- **The gateway `capabilities.tools` flag is not a reliable predictor.** Many models that demonstrably return valid `tool_calls` have `tools: false`. The G2 selector still consults that flag; this is recorded as a **G5 follow-up**, and the safe plain-Markdown fallback is retained.

| Model identifier | Provider | Free/Premium | Gateway tools flag | Streaming | Markdown | Tool calling | Structured output | Limitations | Status |
|---|---|---|---|---|---|---|---|---|---|
| `cx/gpt-6-luna` | OpenAI | Premium | false | Yes | Yes | Yes | Yes | None | VERIFIED |
| `cx/gpt-6.1-sol` | OpenAI | Premium | false | Yes | Yes | Yes | Yes | None | VERIFIED |
| `cx/gpt-6.1-terra` | OpenAI | Premium | false | Yes | Yes | Yes | Yes | None | VERIFIED |
| `cx/gpt-6.2-sol` | OpenAI | Premium | false | Yes | Yes | Yes | Yes | None | VERIFIED |
| `gcli/grok-4.7` | xAI | Free | false | Yes | Yes | Yes | Yes | None | VERIFIED |
| `gh/gpt-4.1` | OpenAI | Free | true | Yes | Yes | Yes | Yes | None | VERIFIED |
| `gh/gpt-4o` | OpenAI | Free | true | Yes | Yes | Yes | Yes | None | VERIFIED |
| `zro-prod/zro/deepseek-v4.1-flash` | DeepSeek | Free | false | Yes | Yes | Yes | Yes | None | VERIFIED |
| `ic-prod/mercury-3` | Inception Labs | Premium | false | Partial | Yes | Yes | Yes | Streaming SSE chunks delivered but no content delta in sampled window; structured returned `finish=length` but content was valid JSON | PARTIALLY VERIFIED |
| `nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | NVIDIA | Premium | true | Partial | Yes | Yes | Yes | Streaming chunks delivered but no visible content delta (reasoning); structured `finish=length` but content valid JSON | PARTIALLY VERIFIED |
| `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b` | NVIDIA | Free | true | Partial | Partial | Yes | No | Reasoning consumes token budget: streaming delta empty; markdown truncates; structured returns thinking dump, not clean JSON | PARTIALLY VERIFIED |
| `ag/gemini-3.8-flash-high` | Google | Premium | true | — | — | — | — | MISSING_CREDENTIAL: 404 `No active credentials for provider: antigravity` | FAILED (environment-blocked) |
| `auto` | Zona (router) | Adaptive | true | — | — | — | — | Virtual router model; 404 `No active credentials for provider: openai` | FAILED (environment-blocked) |
| `cc/claude-opus-5-5` | Anthropic | Premium | false | — | — | — | — | MISSING_CREDENTIAL: 503 wrapping inner `[401] OAuth access token authentication_error` | FAILED (environment-blocked) |
| `cc/claude-sonnet-5-5` | Anthropic | Premium | false | — | — | — | — | MISSING_CREDENTIAL: 503 wrapping inner `[401] OAuth access token authentication_error` | FAILED (environment-blocked) |
| `cor-prod/deepseek-v4-1-flash-1017` | DeepSeek | Premium | false | — | — | — | — | Provider-disabled: 400 `... is turned off on the Coarena Model API rig` | FAILED (environment-blocked) |
| `nvidia/minimaxai/minimax-m3.1-flash` | MiniMax | Premium | false | — | — | — | — | PROVIDER_OUTAGE: client timeout | FAILED (environment-blocked) |
| `tokenharbor/mimo-v2.6-flash:free` | Xiaomi | Free | false | — | — | — | — | QUOTA: 503 wrapping inner `[429] Free allowance isn't available for this account` | FAILED (environment-blocked) |

Counts: 18 probed, 8 fully VERIFIED, 3 PARTIALLY VERIFIED (11 working), 7 FAILED/environment-blocked.

### G3 bounded real-inference verification

Method: the real `render_zona_ui` tool, G3 system prompt, G3 schema validation, and the real SSE stream against `http://localhost:20128/v1`; `temperature: 0`, `maxOutputTokens: 1600`, `maxRetries: 0`, `stopWhen: isStepCount(4)`. One request per prompt; no repair requests. Seven prompts: checklist, quiz, calculator, chart, table, preview, mixed (Markdown + calculator + chart + Markdown). The seven environment-blocked models were not called.

| Model | Scenarios producing a valid spec | Details | Status |
| --- | --- | --- | --- |
| `gh/gpt-4.1` (tools flag true, legacy/high) | **7/7** (8 specs; mixed produced 2) | Checklist, Quiz, calculator (Stack/NumericInput/Slider/Metric + derived), Chart, Table, preview (Container/Tabs/Tab/Text/Button), mixed (calculator + chart, no fallback after the “each component once” instruction). SSE emitted `ui-spec` for every valid spec; text parts preserved. | **INFERENCE-VERIFIED** |
| `gh/gpt-4o` (tools flag true, legacy/high) | **4/7** | Valid: checklist, calculator, chart, preview. Quiz and mixed produced no tool call (plain Markdown). Table was rejected because the model used `align: "number"` (a real model error; strict validation kept Markdown). | **PARTIALLY INFERENCE-VERIFIED** |
| `gcli/grok-4.7` (tools flag false, verified) | **1/7** | Valid: table. Preview rejected (`version: "1"` string). Checklist, quiz, calculator, chart, mixed produced no tool call. The current selector already routes this model to plain Markdown because its catalog flag is false, so users get Markdown, not a broken component. Probe evidence shows simple `tool_calls` work, so this is a selector/flag gap for **G5**, not “unsupported”. | **PARTIALLY INFERENCE-VERIFIED** |

Early bounded attempts exposed fixable generation-shape issues and were addressed in the engine/prompt, not by retrying inference:

- Props placed beside `type`/`id` → prompt now states all fields must be inside `props` and includes per-type examples.
- Bare spec envelope passed instead of `{ spec }` → tool reader accepts both shapes and still validates the spec.
- Table columns carried `currency` → per-column `currency` is now a validated prop.
- Duplicate tool calls produced fallback lines → prompt now says each component exactly once; a re-run of the mixed prompt produced two valid specs and zero fallbacks.

No other active model was tested. Models outside this sample remain **NOT VERIFIED**. No model was marked compatible from fixtures alone.

## 15. Streaming and mixed-content behavior

- G2 ordering is preserved: `text → ui → text → ui → text`. `AssistantContent` renders parts in order; multiple independently stateful components are allowed (max 4 specs per message, prompt asks for at most 3).
- Native tools emit `text-delta`, `ui-spec`, and `ui-fallback` through the existing SSE encoder. Raw tool arguments never enter the text stream.
- A fenced `zona-ui` spec is hidden until it closes and validates; no raw JSON flashes while streaming.
- Completed parts are keyed by `storageKey:part.id`; later text deltas do not remount them, so local state survives streaming.
- No per-component loading animation exists. The approved A2 Elastic Wave remains the only waiting indicator and was not modified.
- Real inference confirmed mixed output: `gh/gpt-4.1` produced Markdown, two valid UI specs, and closing Markdown in one response with ordered parts and two `ui-spec` events.

## 16. State management and persistence behavior

- No schema or migration change. `generation_runs.content_parts` (version 1) already stores the versioned spec, including `derived`, chart/quiz/table/checklist props.
- Interaction state remains **session-only**. No checkbox, slider, quiz, checklist, sort, filter, or input update writes to the database.
- Refresh restores the persisted initial configuration, not the user's last interaction. Checklist completion, quiz answers, table sort/filter/selection, and chart hover reset on refresh.
- The shared state reducer still enforces 30 updates/second. Derived values are computed with `useMemo` from state; no timers, stores, or cross-component writes exist.
- Components from different messages and different Compare generations are isolated by `storageKey` + part id. Regeneration creates new parts and does not inherit old interaction state.
- History restoration re-validates every persisted spec; unsupported versions or malformed parts fall back to raw Markdown. A fixture restores a persisted chart part through `hydrateMessages` and `AssistantContent`.

## 17. Compare Mode compatibility

- Each generation resolves its own strategy, prompt, and parts; a component from one column cannot read another column's state.
- The part root is a container-query context, so 2–4 column grids collapse by component width inside narrow Compare columns rather than by viewport.
- Fixture: a quiz and a checklist rendered side by side keep independent state while both are interactive.
- Compare layout, headers, stop/retry/rating controls, and reading mode were not redesigned.
- Models without the native/fenced strategy keep plain Markdown independently.

## 18. Security boundaries and resource limits

Every spec is untrusted. The G2 boundary is preserved and extended:

- Strict Zod validation, recursive forbidden-key scan (`__proto__`, `constructor`, `prototype`, `className`, `style`, `href`, `src`, `dangerouslySetInnerHTML`, `__html`, `on*`), and a second semantic pass.
- No `eval`, `new Function`, dynamic import, generated JavaScript, HTML injection, iframe, arbitrary CSS, URLs, cookies, tokens, storage, auth, credits, payments, admin actions, or network requests.
- Only the allowlisted action union can mutate state. `copyText` is best-effort clipboard access; it reads nothing.
- Per-part React error boundary: a render failure becomes `Komponen tidak dapat ditampilkan.` without a stack trace or raw schema.

Limits:

| Limit | Value |
| --- | --- |
| Spec bytes | 16 KiB |
| Components | 40 |
| Nesting depth | 8 |
| Children per node | 24 |
| Text per node | 2,000 chars |
| State keys | 24 |
| State string | 500 chars |
| Copy text | 1,000 chars |
| Specs per message | 4 |
| State updates | 30/second |
| Derived keys | 12 |
| Expression depth | 12 |
| Expression nodes | 60 per expression / 300 total |
| Options per control | 10 |
| Checklist items | 30 |
| Quiz questions | 20 |
| Quiz options per question | 6 |
| Table columns / rows / cell | 8 / 40 / 160 chars |
| Chart categories / series / slices / scatter points | 30 / 4 / 12 / 80 |
| Tabs | 6 |

Charts, quizzes, tables, calculators, and all interactions run client-side. No server, worker, browser automation, or paid service was added.

## 19. Dependency and bundle-size impact

- **Dependencies added: none.** `package.json` and `bun.lock` are unchanged.
- Recharts 3.11.3 was measured, not installed: **601,638 B minified / 171,034 B gzip** for the used component subset in an isolated Bun browser build. It would need a lazy chunk plus style overrides.
- G3 adds ~1,400 lines of engine/helpers and ~1,900 lines of renderer code, all inside the existing client bundle. No new chunk, font, icon, animation, or data-grid package.
- Container-query utilities, semantic color tokens, and chart CSS-variable colors are emitted by the existing Tailwind build; the production build succeeds.
- G1/G2 assets (KaTeX, Mermaid, highlight) are unchanged.

## 20. Acceptance scenario results

All scenarios below were exercised through the real G3 engine. “Fixture” means deterministic unit rendering; “Inference” means the bounded real model requests in section 14.

| Scenario | Result | Evidence |
| --- | --- | --- |
| A — Checklist | **FIXTURE-VERIFIED**; **INFERENCE-VERIFIED** on `gh/gpt-4.1` | Checking/unchecking updates `x/3 selesai`; reset returns to 0; two checklists stay independent. Real checklist spec rendered from a valid tool call. |
| B — Quiz (5 questions) | **FIXTURE-VERIFIED**; **INFERENCE-VERIFIED** on `gh/gpt-4.1` | Navigation, selection, feedback, explanation, final `5 dari 5 benar (100%)`, restart. Real quiz spec was valid. |
| C — Discount calculator | **FIXTURE-VERIFIED**; **INFERENCE-VERIFIED** on `gh/gpt-4.1`/`gh/gpt-4o` | Price and slider changes recompute the formatted result immediately; empty/invalid input never corrupts state. Real calculator specs included a derived currency value. |
| D — Chart (credit allocations) | **FIXTURE-VERIFIED**; **INFERENCE-VERIFIED** on `gh/gpt-4.1`/`gh/gpt-4o` | Labels, units, tooltip with real values, `—` for null, responsive `width="100%"`, illustrative caption. |
| E — Structured table | **FIXTURE-VERIFIED**; **INFERENCE-VERIFIED** on `gh/gpt-4.1`/`gcli/grok-4.7` | Sorting, filtering, summary, selection, and copy operate on the supplied rows; `gh/gpt-4o` produced an invalid `align` and safely fell back to Markdown. |
| F — UI preview | **FIXTURE-VERIFIED**; **INFERENCE-VERIFIED** on `gh/gpt-4.1`/`gh/gpt-4o` | Tabs switch locally, local “save” only changes spec state, `fetch` is never called, caption marks the preview as illustrative. |
| G — Mixed response | **FIXTURE-VERIFIED**; **INFERENCE-VERIFIED** on `gh/gpt-4.1` | Fixture: Markdown → calculator → Markdown → chart → Markdown with independent state. Real: two valid specs + Markdown, no fallback after the dedupe instruction. |
| H — Compare Mode | **FIXTURE-VERIFIED**; **INFERENCE-VERIFIED** for independent model outputs | Quiz and checklist side by side stay independent; real compare isolation inherits per-generation parts. |
| I — Invalid specification | **FIXTURE-VERIFIED**; observed in real inference | Malformed chart/table specs produce one fallback line, keep surrounding Markdown, and never throw. A derived division by zero renders `—`. |
| J — Conversation history | **FIXTURE-VERIFIED** | Persisted `content_parts` with a chart restore through hydration and `AssistantContent`; interaction state intentionally resets to the initial configuration. |

No prompt-specific hardcoded demo page or route was added. Inference failures are recorded above rather than converted into fixture claims.

## 21. Modified files

New:

- `src/lib/generative-ui/{calc,chart,checklist,quiz,table}.ts`
- `src/components/chat/generative-ui/{ChartView,ChecklistBlock,DataTableView,QuizView}.tsx`
- `tests/unit/generative-ui-g3.test.tsx`
- `docs/g3-report.md`

Changed:

- `src/lib/generative-ui/{schema,catalog,state,prompt,tool,capability}.ts`
- `src/components/chat/generative-ui/{registry,GenerativeUiPart}.tsx`
- `src/styles/app.css` (semantic success/danger tokens only)
- `tests/unit/system-prompt.test.ts` (component-count wording)
- `docs/prompts/p1–p5.md` and `docs/model-capability-probe.*` were already modified by the owner/director and are **not** part of the G3 commits.
- The G3 test file is `tests/unit/generative-ui-g3.test.tsx` (40 tests) and the prompt wording update is `tests/unit/system-prompt.test.ts`.

Not changed: composer, model selector, Compare Mode layout, Elastic Wave, Markdown renderer, pricing/credits/entitlements, 9Router, Cloudflare, Altare, CSP, database schema/migrations.

## 22. Validation results

Run on 2026-12-25 from the repository root.

```text
$ bun x tsc --noEmit
(no output, exit 0)

$ bun x biome check ./src
Checked 309 files in 1700ms. No fixes applied.
Found 4 warnings.
```

The 4 warnings are the pre-existing `!important` declarations in the global reduced-motion block; no G3 file adds one.

```text
$ bun run build
✓ built in 11.60s
[success] [nitro] You can preview this build using `npx vite preview`
```

Focused suites:

```text
$ bun x vitest run tests/unit/generative-ui.test.tsx tests/unit/generative-ui-g3.test.tsx
Test Files  2 passed (2)
     Tests  70 passed (70)

$ bun x vitest run tests/unit/generative-ui.test.tsx \
    tests/unit/generative-ui-g3.test.tsx tests/unit/system-prompt.test.ts \
    tests/unit/conversation-hydration.test.ts
Test Files  4 passed (4)
     Tests  93 passed (93)
```

Full suite (final run, after the G3 test fixture was made linear):

```text
$ bun x vitest run
Test Files  7 failed | 199 passed | 7 skipped (213)
     Tests  10 failed | 1603 passed | 72 skipped (1685)
  Duration  762.13s
```

None of the failing files imports a G3 module:

| Failure | Classification |
| --- | --- |
| `tests/unit/extract.test.ts` (1) | Known pre-existing R2 `getObject` mock mismatch. |
| `tests/unit/p3-cutover.test.ts` (1) | Known pre-existing model registry cutover candidates. |
| `tests/unit/auth-pages.test.tsx` (2) | Known pre-existing brand-link accessible name. |
| `tests/integration/payments-core.test.ts` (3) | Known pre-existing payments env disabled locally. |
| `tests/integration/artifact-context.test.ts` (1) | Known parallel PostgreSQL/R2 load failure. |
| `tests/integration/admin-routes.test.ts` (1) | 36s timeout under full-suite load; **passes in isolation**. |
| `tests/integration/artifact-compare.test.ts` (1) | Load-related under the full suite; **passes in isolation**. |

Isolation check:

```text
$ bun x vitest run tests/integration/admin-routes.test.ts tests/integration/artifact-compare.test.ts
Test Files  2 passed (2)
     Tests  26 passed (26)
```

The G3 suite itself passes in the full run; its earlier failure was an exponential test fixture that was replaced with a linear tree and re-verified.

Bounded real-inference results are in section 14; they are not part of the automated suite.

## 23. Atomic commit hashes

| Commit | Message |
| --- | --- |
| `01fd8c4` | `feat(generative-ui): add safe derived state and interactive component schema` |
| `9498e6a` | `feat(generative-ui): render charts, quizzes, checklists, and structured tables` |
| `08dd6af` | `test(generative-ui): cover derived state, controls, charts, tables, quizzes, and checklists` |
| docs commit | `docs(g3): report interactive components and model evidence` (this report) |

The prompt/tool guidance and capability caveat are included in `9498e6a`; the docs report is committed separately.

## 24. Remaining limitations

- Only `gh/gpt-4.1` produced all seven scenario specs; `gh/gpt-4o` and `gcli/grok-4.7` are partial. The other 15 active models were not probed for G3, and all gateway models outside the registry are **NOT VERIFIED**.
- The selector still trusts the unreliable gateway `capabilities.tools` flag. Models such as `gcli/grok-4.7` that can call tools may stay on plain Markdown until G5 reconciles the flag. This is a deliberate safe fallback, not a compatibility claim.
- Tool-envelope tolerance accepts `{ spec }` and a bare spec envelope. Version is still a literal `1`; a string `"1"` is rejected (observed on `gcli/grok-4.7`).
- Duplicate spec ids become fallback lines rather than silent dedupe.
- Interaction state is session-only; refresh restores initial state. There is no debounced persistence because G2 established none.
- No “continue conversation” action; generated forms cannot submit messages. This prevents hidden messages but limits conversational forms.
- Custom SVG, Mermaid-in-GenUI, and sandboxed HTML remain G4.
- Charts are hand-rolled SVG; no zoom/pan, stacked series, dual axes, or animation. Recharts remains an option for G4 if those needs become real.
- Copy serializes table/checklist data and response text, not component state.
- Light/dark appearance, spacing in narrow Compare columns, quiz feedback feel, chart legibility, and table density are **PENDING OWNER VISUAL**.
- The pre-existing full-suite failures listed in section 22 are unrelated to G3 and were verified against their known causes; `admin-routes` and `artifact-compare` pass in isolation and are load-sensitive.

## 25. Manual verification prompts

Run in normal chat, then repeat in Compare Mode with two tool-capable models:

1. `Buat checklist deploy aplikasi web dengan 5 langkah, lalu jelaskan singkat.` — check two items, confirm progress, reset, copy; refresh and confirm initial state returns.
2. `Buat kuis 5 pertanyaan tentang dasar React.` — answer correctly and incorrectly, navigate, check explanations, finish, restart; confirm answers are hidden before checking.
3. `Buat kalkulator diskon: input harga, slider diskon, hasil Rupiah otomatis.` — change price and slider; type an empty/invalid price; confirm the last valid result remains and the message is specific.
4. `Buat grafik batang alokasi kredit Free 100, Pro 500, Max 1500, tandai data ilustratif.` — hover each bar, confirm real values and `—` for missing data, check light/dark.
5. `Buat tabel perbandingan 3 model AI yang bisa diurutkan dan difilter.` — sort both directions, filter, select rows, copy, check the summary footer.
6. `Buat pratinjau UI halaman tagihan SaaS dengan tab Paket/Penggunaan dan tombol simulasi.` — switch tabs, press the local button, confirm no account/payment change and the illustrative caption.
7. `Jelaskan diskon, buat kalkulator diskon, grafik penghematan 10/20/30 persen, lalu tutup dengan saran.` — confirm Markdown → components → Markdown order, independent state, and no raw JSON.
8. In Compare Mode, ask two models for different components; interact with one column and confirm the other is unaffected.
9. Send an intentionally invalid/oversized request if possible; confirm Markdown remains and at most one restrained fallback line appears.
10. Confirm the Elastic Wave remains the only loading indicator and disappears on the first text or valid component.

## 26. Integration points for G4

- **Calculation**: `evaluateCalcExpression`, `evaluateCalcDerived`, `analyzeCalcExpression`, `formatCalcNumber`, and `CALC_LIMITS` are React-free. Bind them to SVG attributes and animation steps instead of adding math to renderers.
- **Schema**: extend `GENERATIVE_UI_COMPONENT_TYPES`, prop schemas, and `semanticError` in `schema.ts`; bump `GENERATIVE_UI_VERSION` only for breaking changes. New limits belong in `GENERATIVE_UI_LIMITS` or `CALC_LIMITS`.
- **Catalog/registry**: add a catalog entry and a registry entry; the prompt and tool description update automatically. Keep one registry.
- **State**: `GenerativeUiPart` is the only state boundary; `dispatch` + `acceptGenerativeUiUpdate` are the rate-limited mutation seam. Derived values already flow through `GenerativeUiRenderContext.derived`.
- **Charts**: `chart.ts` exposes scales, segments, label stepping, colors, and pie arcs; a G4 custom-SVG renderer can reuse them.
- **Parts/SSE**: `ResponsePart`, `appendUiSpecPart`, and `createGenerativeUiSseStream` are the seams for new part kinds or incremental specs.
- **Persistence**: `content_parts` is versioned; new node types need no migration unless interaction state becomes persistent.
- **Prompts**: `prompt.ts` builds both native-tool and fenced guides from the catalog; capability selection remains `capability.ts`.
- **G5 follow-up**: reconcile the gateway `capabilities.tools` flag with behavioral evidence before enabling GenUI for models flagged false.

## Final decision

**PASS** for G3: the G2 engine was extended without replacement, all requested component families, the safe calculation engine, charts, tables, checklists, quizzes, forms, previews, prompt strategy, security limits, fixtures, typecheck, lint, build, and the `gh/gpt-4.1` real-inference path are implemented and verified.

**PARTIAL / NOT VERIFIED** for model compatibility beyond the sampled models (`gh/gpt-4.1` full, `gh/gpt-4o` and `gcli/grok-4.7` partial; 15 other active models untested). **PENDING OWNER VISUAL** for appearance and interaction feel. G4 was not started.
