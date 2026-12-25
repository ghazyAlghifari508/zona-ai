# G4 — Custom Visualizations & Advanced Rendering Report

**Date**: 2026-12-25
**Branch**: `main`, base commit `8f4ed59`
**Decision**: **PASS** for the G4 implementation, SVG security, structured diagrams, animation, function plots, previews, fixtures, and the verified model paths. Model coverage beyond the sampled models remains **PARTIAL / NOT VERIFIED**. Sandboxed HTML is **NO-GO / INTENTIONALLY DEFERRED**. Owner-side visual verification is still required.

Classifications:

- **IMPLEMENTED** — source-level implementation, typechecked and linted.
- **FIXTURE-VERIFIED** — deterministic unit/integration test.
- **INFERENCE-VERIFIED** — bounded real request through 9Router using the G4 tool, prompt, schema, and SSE path.
- **PENDING OWNER VISUAL** — appearance, spacing, readability, and interaction feel.
- **NOT VERIFIED** — no evidence in this environment.
- **FAILED** — attempted and did not complete; classified.
- **INTENTIONALLY DEFERRED** — deliberately not built, with rationale.

---

## 1. G3 readiness assessment

G3 is complete at `8f4ed59`. Read before coding: `AGENTS.md`, `DESIGN.md`, `docs/g3-report.md` (§26), `docs/model-capability-probe.md`, and the G2/G3 engine.

Verified:

- One versioned schema, catalog, and `GENERATIVE_UI_REGISTRY`; ordered response parts; local state + derived values; SSE and persistence; Compare isolation.
- `MermaidBlock.tsx` and `mermaid@11.17.2` already exist for PRD Markdown; `MermaidBlock` was inspected and left unchanged.
- No G3 blocker was found. G4 extends the same engine; no second registry or rendering framework was added.

Changes made to existing G3 boundaries during G4 are additive and documented in section 16: `Svg`/`Plot` component types, optional static mockup `Button.action`, hyphenated state keys, `sqrt`, numeric literal strings, bounded preview limits (80 components / 32 KiB), and 4-number SVG view boxes.

## 2. Final advanced visualization architecture

```
assistant text / native tool calls / fenced blocks
        │
        ├── render_zona_ui  → ResponsePart { kind: 'ui' | 'ui-fallback' }
        │      └── G3 components (now incl. interactive Svg + Plot)
        ├── render_zona_visual → ResponsePart { kind: 'visual' | 'visual-fallback' }
        │      ├── svg       → declarative SVG element tree
        │      ├── diagram   → structured flow / sequence / ER spec
        │      └── animation → SVG document + bounded step timeline
        └── zona-ui / zona-visual fences → same parts
        ▼
AssistantContent → ordered Markdown | GenerativeUiPart | VisualizationPart
        ▼
generation_runs.content_parts (jsonb, version 1)
```

- `ResponsePart` gains `{kind:'visual', id, spec}` and `{kind:'visual-fallback', id}` with stable ids (`visual-<id>`, `visual-fallback-<n>`).
- Visual parts are positioned exactly where the model emits them; Markdown before, between, and after is preserved.
- `VISUAL_REGISTRY` is a three-entry kind switch (`svg`, `diagram`, `animation`), not a per-illustration component registry.
- Every visual part has its own error boundary (`Visualisasi tidak dapat ditampilkan.`), namespace, and state (animation only).
- `render_zona_visual` is a second native tool next to `render_zona_ui`; the fenced `zona-visual` protocol covers structured-text models.

## 3. Custom SVG implementation

**Choice: declarative SVG element tree validated by Zod, not sanitized raw markup.**

`src/lib/generative-ui/svg.ts` defines a strict discriminated element model:

- Elements: `g`, `rect`, `circle`, `ellipse`, `line`, `polyline`, `polygon`, `path`, `text`, `tspan`, `defs`, `clipPath`, `marker`, `linearGradient`, `radialGradient`, `stop`.
- Props: position/dimensions, `points`, `d`, `content`, fill/stroke/opacity, stroke caps/joins, fill rule, text anchor/baseline/font size/weight, structured `transform` (`translate`, `rotate`, `scale`), `rotation`/`rotateOrigin`, `clipPath`, markers, gradient coordinates/units, stops.
- Colors: hex, `rgb()/rgba()`, `hsl()/hsla()`, `currentColor`, `none`, `transparent`, `white`, `black`, and read-only `var(--token)` references. `url(...)` is accepted only for local `#id` references.
- View boxes: `[width, height]` or `[minX, minY, width, height]` with positive dimensions.
- IDs may sit on the node (`id`) or inside `props`; conflicting ids are rejected. IDs are namespaced per part (`svgNamespace(storageKey-partId)`) and every internal reference is rewritten to the namespaced id at render time.
- `SvgCanvas.tsx` renders only the allowlisted elements through an explicit switch. No HTML, DOM string injection, `dangerouslySetInnerHTML`, or raw SVG insertion is used.

Interactive SVG reuses G3 state: `Svg` is a G3 component, so `NumericInput`, `Slider`, `Select`, `Button`, `visible`, `disabled`, and `derived` values manipulate geometry, color, opacity, and text through the existing reducer. `Plot` is a G3 component too.

## 4. SVG sanitization and security strategy

Security is enforced before render by schema + semantic validation:

- Strict Zod objects reject unknown keys; a recursive scan rejects `__proto__`, `constructor`, `prototype`, `dangerouslySetInnerHTML`, `__html`, `className`, `style`, `href`, `src`, and `on*`.
- Element/attribute allowlists: each element type has an explicit prop set (for example `d` only on `path`, `points` only on polyline/polygon, `stop` only inside gradients, `tspan` only inside text).
- Rejected by construction: `script`, `foreignObject`, `image`, `style`, `animate*`, `set`, `use`, `filter`, external URLs, event handlers, embedded HTML, external fonts/stylesheets, and arbitrary CSS.
- Path data is limited to SVG path commands/numbers; point lists must be even-length numeric lists.
- Internal references (`url(#id)`, `#id`) must resolve to an existing id of the right kind (`clipPath`, `marker`, gradient); references outside the visualization namespace cannot be expressed.
- Limits: 200 elements, depth 12, 2,000 path/point chars, 500 text chars, view box ≤ 10,000, coordinates ≤ 100,000, 64 references, 32 KiB visual spec (24 KiB/32 KiB G3 limits after preview expansion).
- Text is rendered as React text nodes, never HTML. No CSP change was made and none is relied on.

DOMPurify was not added: the declarative tree never parses or injects raw markup, so a sanitizer would be redundant. DOMPurify exists transitively under Mermaid but is not used by G4.

## 5. Diagram library evaluation and architectural decision

**Decision: structured graph specs rendered by the G4 SVG system; Mermaid is not used inside Generative UI.**

Evidence:

- `mermaid@11.17.2` is already a dependency for PRD Markdown. The existing build emits **42 Mermaid-related client chunks totaling 2,279,366 B raw** (about 2.28 MB) across diagram types; the main conversation chunk is ~936 KB. Mermaid also brings its own DOMPurify/sanitizer, theme, layout engines, and DOM-replacing renderer.
- `MermaidBlock.tsx` already uses `securityLevel: 'strict'`, but it renders by parsing the returned SVG string and calling `replaceChildren`. Reusing that path for model-generated GenUI would add a second SVG injection boundary and Mermaid-specific healing/retry logic to the ordered part pipeline.
- G4 needs readable labels, consistent arrows, light/dark, auto-layout, responsive sizing, and Compare columns. A structured spec gives deterministic layout, namespaced markers, CSS-variable colors, and no new bundle.

Implemented `diagram` kinds:

- `flow` — layered longest-path layout (LR/TB), node shapes `box`, `diamond`, `pill`, `circle`, `cylinder`, `entity`; cubic routed edges with arrow markers; edge labels; tone palette.
- `sequence` — participant headers, dashed lifelines, ordered messages with sync/async/return styling, labels.
- `er` — entity boxes with fields and relation edges.
- Limits: 24 nodes, 40 edges, 8 fields, labels ≤ 80 chars, detail ≤ 120 chars. `lineStyle` (`solid|dashed`) replaces the forbidden `style` key.

The existing Markdown `MermaidBlock` remains untouched for PRD diagrams.

## 6. Mathematical and scientific visualization capabilities

- Standard quantitative charts continue to use the G3 `Chart` component.
- `Plot` is a G3 component for function graphs: a restricted `CalcExpression` with free variable `x`, coefficient refs to state/derived values, configurable domain, samples (20–400), labels, units, height (120–400), annotations, and caption. Sampling uses `evaluateCalcExpression` per point; errors/non-finite results break the path into gaps instead of inventing values. Y-domain auto-scales or uses explicit bounds; ticks are nice-number generated.
- `calc.ts` gained `sqrt` (negative → `invalid-operation`) and accepts numeric literal strings that parse to finite numbers (no eval).
- Geometry, vectors, matrices, data structures, and processes are composed with the interactive `Svg` component and existing controls/derived values (for example a right triangle from three bound lines, hypotenuse via `sqrt(a²+b²)`, area via `(a*b)/2`, and a formatted `Metric`).
- Illustrative vs precise: prompt requires captions for assumed/illustrative data; plots show units and domain explicitly.

## 7. Interactive SVG state bindings

`Svg` element props accept literal values or `{"state":"key"}` / `{"derived":"key"}` for numeric props (`x`, `y`, `width`, `height`, `cx`, `cy`, `r`, `rx`, `ry`, `x1`, `y1`, `x2`, `y2`, `dx`, `dy`, `strokeWidth`, `opacity`, `fillOpacity`, `strokeOpacity`, `fontSize`, `rotation`, marker dimensions, stop opacity) and string props (`content`, `fill`, `stroke`, `stopColor`). Visibility uses the existing condition shape.

- Semantic validation checks refs exist and state types match (numeric props require number state; fill/stroke require string state).
- Runtime resolves state/derived values; derived errors fall back to `—`/omitted attributes; paint is re-validated at runtime (`resolveSvgPaint`), so an arbitrary string bound into `fill` cannot become a URL or CSS injection.
- Existing G3 actions drive the SVG; no separate interaction engine or DOM manipulation exists.
- Fixture: a right triangle whose base/height inputs update three lines and an area metric; a slider can drive rotation/opacity similarly.

## 8. Declarative animation architecture

`animation` visual specs pair an SVG document with 1–24 steps:

- Step fields: `id`, optional `label`, `active` element ids, and `overrides` per element (`opacity`, `fill`, `stroke`, `strokeWidth`, `x`, `y`, `scale`).
- Validation rejects duplicate step ids and targets not present in the SVG; duration is 200–8000 ms.
- `animation.ts` holds pure navigation/merge helpers (`createAnimationState`, `nextAnimationStep`, `previousAnimationStep`, `resetAnimation`, `resolveAnimationFrame`).
- `AnimationView.tsx` is trusted React logic: play/pause via interval, previous/next/reset, step label (`aria-live`), active-element highlight (blue stroke + opacity), and CSS transitions on opacity/fill/stroke. No animation framework, no AI scripts.
- `prefers-reduced-motion` disables autoplay and automatic advancement and turns off transitions; manual stepping still works. `IntersectionObserver` pauses playback when the visualization leaves the viewport.
- No continuous animation runs for historical messages unless the user presses play.
- Fixture: binary-search array with boundary/midpoint highlights, found-cell fill override, controls, and independent instances.

## 9. Advanced UI preview capabilities

G3 previews were assessed: layout, controls, tabs, tables, metrics, charts, and SVG already cover most requests; the main gaps were static mockup buttons, stronger palette/surface choices, and component-count headroom.

Added constrained tokens:

- `Container`: `radius` (`none|sm|md|lg`), `elevation` (`none|subtle`), backgrounds `accent-blue`, `accent-coral`, `accent-marigold`, `accent-midnight`, `sky`, `ink`.
- `Text`: `size` `xl|2xl`, `font` `sans|serif|mono`, `color` `inverse`.
- `Button`: optional `action` renders a disabled static mockup button; functional buttons still require allowlisted actions.
- Bounded limits raised to 80 components and 32 KiB to allow a full landing/pricing preview.

Previews can therefore look like a different product (colored hero panel, serif display type, inverse text, soft elevation, tabs, metrics) while the surrounding chat chrome stays ZonaLLM. No device frames, browser chrome, or preview toolbars were added. Fixture: a coral minimalist landing preview with serif headline and tabs.

## 10. Sandboxed HTML evaluation and GO/NO-GO decision

**Decision: NO-GO / INTENTIONALLY DEFERRED.**

Rationale:

- Declarative UI + interactive SVG + advanced preview tokens already cover the requested previews (landing pages, dashboards, settings, mobile screens, pricing) without arbitrary HTML.
- A safe HTML preview would need a second sanitizer stack (HTML + CSS), a strict sandboxed iframe with a dedicated CSP, navigation/form/popup/download blocking, resource-loading CSS rejection, and payload limits. It would also need a separate interaction bridge to keep interactivity inside the trusted declarative engine.
- `sandbox` without `allow-same-origin` and without `allow-scripts` is safe but display-only and cannot support local interactions; adding scripts would violate the no-AI-JavaScript rule and the no `allow-scripts` + `allow-same-origin` rule.
- The marginal capability over declarative previews is small compared with the added security surface and maintenance cost. The main application CSP was not weakened.

## 11. AI visualization selection strategy

- The G3 guide now documents `Svg`, `Plot`, and `render_zona_visual` with an interactive-triangle and quadratic-plot example.
- `visual-prompt.ts` adds a compact advanced-visualization guide: explanation → Markdown; comparison → Markdown table; adjustable calculation → G3 controls; quantitative data → Chart; architecture/sequence/ER → diagram; custom geometric/scientific illustration → SVG; algorithm/lifecycle → animation; interface concept → G3 preview.
- Models are told to pick the simplest mechanism, combine types in one response, place visuals at the relevant position, never emit raw SVG/Mermaid/HTML/JSON, and never repeat a component.
- Capability selection remains `native-tools` → `structured-text` → `plain-markdown`. Native models receive both tools; structured-text models receive fenced `zona-ui` / `zona-visual` guidance; plain-markdown models receive neither and load no visualization.
- No keyword routing and no secondary AI model were added. The gateway `capabilities.tools` caveat from G3 still applies (section 12).

## 12. Actual model compatibility findings

Registry evidence from `docs/model-capability-probe.md` is unchanged: 18 active models, 11 working (8 VERIFIED + 3 PARTIALLY VERIFIED), 7 environment-blocked (4 MISSING_CREDENTIAL, 1 provider-disabled, 1 PROVIDER_OUTAGE, 1 QUOTA), and `nemotron-3.5-lightning` is the one genuinely weak working model (plain Markdown). The 7 blocked models were not called. The gateway `capabilities.tools` flag remains unreliable and is a **G5 follow-up**; models flagged `false` such as `cx/gpt-6.x-sol` and `gcli/grok-4.7` demonstrably call tools but are currently routed to plain Markdown by the selector.

Bounded G4 inference (real `render_zona_ui` + `render_zona_visual`, G4 prompt, real SSE/schema, `temperature: 0`, `maxOutputTokens: 2200`, `maxRetries: 0`, `stopWhen: isStepCount(4)`; no repair requests):

| Model | Scenarios | Result | Status |
| --- | --- | --- | --- |
| `gh/gpt-4.1` | architecture, sequence, SVG, animation | Architecture: valid flow diagram (5 nodes, 8 edges). Sequence: valid sequence diagram (3 participants, 4 messages). SVG: valid labelled right triangle (2 valid specs, 8 elements each). Animation was rejected before schema hardening (`fontWeight` string) and was not re-probed after due to a 429 utility rate limit. | **PARTIALLY INFERENCE-VERIFIED** |
| `cx/gpt-6.2-sol` | animation, mixed | Animation: valid binary-search animation (67 elements, 3 steps, `text → visual → text`). Mixed: valid `text → animation (43 elements, 4 steps) → text → Chart UI → text → Quiz UI → text`. | **INFERENCE-VERIFIED** |
| `cx/gpt-6.1-sol` | interactive geometry, function plot, preview | Interactive geometry: valid G3 `Svg` triangle with 2 numeric inputs, 2 metrics, caption (second tool call; first failed). Function plot: valid `Stack/Heading/Row/3×NumericInput/Plot/Button`. Preview: valid 38-component landing preview (second tool call; first failed on a non-numeric literal). | **INFERENCE-VERIFIED** |
| `gh/gpt-4o` | — | G4 probes returned gateway `429` utility-model rate limits before generation; not a model-capability result. | **NOT VERIFIED (environment rate limit)** |

Observed malformed outputs and how the engine handled them:

- SVG attributes placed beside `type`/`id` instead of inside `props`, and `elements` instead of `children` for groups → rejected; prompt now shows the exact element shape and examples.
- `viewBox: [0, height]` → rejected (width must be positive); four-number view boxes are now accepted; prompt states both forms.
- Derived expression `sqrt` missing → added `sqrt`; numeric literal strings now coerce when they are plain numbers.
- Kebab-case state/derived keys → state keys now allow hyphens.
- `fontWeight` strings/keywords on SVG text → accepted (`100–900` or `normal|bold|bolder|lighter`).
- Text presentation props on `<g>` → allowed for inherited text styling.
- Plot height/sample values outside narrow enums → changed to bounded ranges; Chart height is also a bounded range.
- Preview exceeded 40 components → limits raised to 80 components / 32 KiB.
- Static preview buttons omitted `action` → allowed as disabled mockup buttons.
- Multiple tool calls sometimes repeated the same spec or produced one invalid + one valid spec → invalid/duplicate calls become restrained fallback lines; the valid spec still renders. The model itself made the extra calls; the application made no repair request.

No model was marked compatible from fixtures alone. Other active models are **NOT VERIFIED**.

## 13. Streaming integration

- `parseResponseParts` recognizes `zona-visual` fences alongside `zona-ui`, keeps unclosed fences pending (no raw JSON/SVG leak), and emits `visual` / `visual-fallback` parts in order.
- Native tools emit `visual-spec` / `visual-fallback` through the existing SSE encoder; the compare stream and client handlers (normal, compare, retry) handle them.
- Parts are keyed by `storageKey:part.id`; later text deltas do not remount them. Multiple visual types and G3 components coexist with independent state.
- No incomplete SVG/diagram/animation renders: validation completes before the part exists.
- The approved A2 Elastic Wave is unchanged and remains the only loading indicator.
- Real mixed inference (`cx/gpt-6.2-sol`) confirmed ordered text/animation/Chart/Quiz parts in one response.

## 14. Persistence and history restoration

- No migration. `generation_runs.content_parts` stores validated `visual` specs (source representation, never rendered DOM) and visual fallbacks; ordering is the array order.
- `normalizeResponseParts` re-validates every persisted visual spec on hydration; unknown versions or malformed specs return `null` so the message falls back to raw content.
- Legacy Markdown and G3 messages remain compatible; old parts have no visual kinds and are unaffected.
- Interaction/animation state is session-only: step index, play state, slider positions, and SVG bindings reset to the initial spec on refresh. No animation frames or interactions write to the database.
- Fixture: a persisted diagram and animation restore through `hydrateMessages` and `AssistantContent`.

## 15. Compare Mode compatibility

- Visual parts live on each generation run; ids are per generation/part, and `svgNamespace(storageKey-partId)` isolates SVG ids and internal refs between columns and messages.
- Fixture: two visualizations with the same spec rendered under different storage keys produce unique DOM ids; an animation in one column does not change the other; two compare-style parts keep independent state.
- Diagrams use responsive viewBox scaling with horizontal scroll and a minimum readable width; narrow columns remain usable.
- Compare layout, headers, controls, and reading mode were not redesigned. Unsupported models keep Markdown/G3 behavior.

## 16. Security boundaries and resource limits

- Declarative SVG only; no raw markup, `eval`, `new Function`, generated JavaScript, HTML, iframe, network request, external resource, cookie/token access, or DOM manipulation.
- Strict Zod at every boundary + recursive forbidden-key scan + element/attribute allowlist + reference validation + runtime paint validation.
- Visual spec limits: 32 KiB, 3 visual specs per message, 200 SVG elements, depth 12, 2,000 path/point chars, 500 text chars, 64 refs, 24 diagram nodes, 40 edges, 8 entity fields, 24 animation steps, 200–8,000 ms duration.
- G3 limits after G4: 80 components, 32 KiB spec, depth 8, 24 children/node, 2,000 text chars, 24 state keys, 12 derived keys, 60 expression nodes, 30 update/s.
- Animation: one interval per playing instance, paused offscreen, disabled autoplay under reduced motion, no historical auto-play.
- No new server, worker, Chromium, paid service, or CSP change.

## 17. Dependency and bundle-size impact

- **Dependencies added: none.** `package.json` and `bun.lock` unchanged. No Mermaid, charting, animation, or sanitizer package was added.
- Measured build output before G4 (G3 build): client JS **5,192,650 B** across 190 files; main conversation chunk ~914 KB; CSS **107,808 B**.
- Measured after G4: client JS **5,234,971 B** across 190 files (**+42,321 B raw, ~0.8%**); conversation chunk ~936 KB (**+22 KB raw**); CSS **111,571 B** (**+3,763 B raw**).
- Existing Mermaid chunks (42 files, 2,279,366 B raw) are unchanged and not loaded for G4 visualizations.
- The build succeeds; no new async chunk or loading animation was added. This is not a zero-impact change.

## 18. Acceptance scenario results

| Scenario | Result | Evidence |
| --- | --- | --- |
| A — Technical architecture | **FIXTURE-VERIFIED**; **INFERENCE-VERIFIED** (`gh/gpt-4.1`) | Flow diagram with Browser → Cloudflare → App server → AI gateway, directional arrows, labels. Real flow diagram 5 nodes/8 edges. |
| B — Interactive geometry | **FIXTURE-VERIFIED**; **INFERENCE-VERIFIED** (`cx/gpt-6.1-sol`) | G3 `Svg` triangle with base/height inputs, derived area/hypotenuse (`sqrt`), metric; real `Svg` spec with 2 inputs and 2 metrics. |
| C — Binary search animation | **FIXTURE-VERIFIED**; **INFERENCE-VERIFIED** (`cx/gpt-6.2-sol`) | Array cells, boundary/midpoint highlights, found-cell fill, play/pause/prev/next/reset. Real animation 67 elements/3 steps. |
| D — Mathematical function | **FIXTURE-VERIFIED**; **INFERENCE-VERIFIED** (`cx/gpt-6.1-sol`) | Quadratic `Plot` with coefficient input; real `Stack/Heading/Row/3×NumericInput/Plot/Button`. |
| E — Sequence diagram | **FIXTURE-VERIFIED**; **INFERENCE-VERIFIED** (`gh/gpt-4.1`) | Browser/app/model lifelines, request/stream/return messages; real sequence 3 participants/4 messages. |
| F — Custom interface preview | **FIXTURE-VERIFIED**; **INFERENCE-VERIFIED** (`cx/gpt-6.1-sol`) | Coral serif landing preview with tabs; real 38-component preview. |
| G — Mixed visualization response | **FIXTURE-VERIFIED**; **INFERENCE-VERIFIED** (`cx/gpt-6.2-sol`) | Fixture: Markdown → animation → Markdown → quiz. Real: text → animation → text → Chart → text → Quiz → text. |
| H — Compare Mode | **FIXTURE-VERIFIED**; namespacing/isolation tests | Unique SVG ids across storage keys; independent animation state; Compare layout unchanged. |
| I — Invalid visualization | **FIXTURE-VERIFIED**; observed in real inference | Unsafe SVG/URLs/scripts/refs/elements, invalid animation targets, oversized payloads rejected; Markdown preserved; one fallback line. |
| J — Conversation restoration | **FIXTURE-VERIFIED** | Persisted diagram and animation restore through hydration and `AssistantContent`. |
| K — Ordinary chat regression | **FIXTURE-VERIFIED** | Plain prompt stays one text part; no visualization guide for `plain-markdown`; no SVG/visual controls rendered; no new heavy dependency. |

## 19. Modified files

New:

- `src/lib/generative-ui/{svg,visual-schema,diagram,animation,visual-prompt,visual-tool}.ts`
- `src/components/chat/generative-ui/{SvgCanvas,PlotView}.tsx`
- `src/components/chat/generative-ui/visual/{DiagramView,AnimationView,VisualizationPart}.tsx`
- `tests/unit/generative-ui-g4.test.tsx`
- `docs/g4-report.md`

Changed:

- `src/lib/generative-ui/{schema,catalog,calc,parts,parts-state,ai-content,sse,prompt}.ts`
- `src/lib/ai/{multiplex,system-prompt}.ts`
- `src/server/core/chat.ts`, `src/routes/chat/$conversationId.tsx`
- `src/components/chat/AssistantContent.tsx`, `src/components/chat/generative-ui/{GenerativeUiPart,registry}.tsx`

Not changed: composer, model selector, Compare Mode layout, Elastic Wave, Markdown renderer, `MermaidBlock`, pricing/credits, 9Router, Cloudflare, Altare, CSP, database schema/migrations. `docs/prompts/*` and `docs/model-capability-probe.*` were already modified by the owner/director and are not part of G4 commits.

## 20. Validation results

```text
$ bun x tsc --noEmit
(no output, exit 0)

$ bun x biome check ./src
Checked 320 files in 1991ms. No fixes applied.
Found 4 warnings.
```

The 4 warnings are the pre-existing `!important` declarations in the reduced-motion block.

```text
$ bun run build
✓ built in 11.92s
[success] [nitro] You can preview this build using `npx vite preview`
```

Focused suites:

```text
$ bun x vitest run tests/unit/generative-ui.test.tsx \
    tests/unit/generative-ui-g3.test.tsx tests/unit/generative-ui-g4.test.tsx \
    tests/unit/system-prompt.test.ts tests/unit/conversation-hydration.test.ts
Test Files  5 passed (5)
     Tests  134 passed (134)
```

Full suite:

```text
$ bun x vitest run
Test Files  5 failed | 202 passed | 7 skipped (214)
     Tests  7 failed | 1646 passed | 72 skipped (1725)
  Duration  512.76s
```

Failing files are the known pre-existing set and a load-sensitive integration file:

| Failure | Classification |
| --- | --- |
| `tests/unit/extract.test.ts` (1) | Known pre-existing R2 mock mismatch. |
| `tests/unit/p3-cutover.test.ts` (1) | Known pre-existing registry cutover candidates. |
| `tests/unit/auth-pages.test.tsx` (2) | Known pre-existing brand-link accessible name. |
| `tests/integration/payments-core.test.ts` (3) | Known pre-existing payments env disabled locally. |
| `tests/integration/admin-pagination-db.test.ts` (file-level) | Load-sensitive under the full suite; **11/11 pass in isolation**. |

No G4 test failed in the full run. Bounded inference results are in section 12 and are not part of the automated suite.

## 21. Atomic commit hashes

| Commit | Message |
| --- | --- |
| `3b346b7` | `feat(generative-ui): add declarative SVG, diagram, animation, and plot schemas` |
| `6c8ebd5` | `feat(generative-ui): render SVG, diagrams, animations, and function plots` |
| `17a9c57` | `test(generative-ui): cover SVG security, diagrams, animation, plots, and visual parts` |
| docs commit | `docs(g4): report custom visualizations and rendering decisions` (this report) |

## 22. Remaining limitations

- Only the sampled models in section 12 were probed for G4; the 7 environment-blocked models were not called, and `gh/gpt-4o` was blocked by a 429 utility rate limit during G4 probing.
- The selector still trusts the unreliable `capabilities.tools` flag; `cx/gpt-6.x-sol` and `gcli/grok-4.7` can call tools but currently stay on plain Markdown. G5 follow-up.
- SVG is declarative, not full SVG: no `use`, filters, masks, textPath, external fonts, or raw markup. Complex illustrations may need composition or a future approved extension.
- Diagram auto-layout is a layered/sequence/ER layout, not a general graph optimizer; dense graphs may have crossing edges. Very wide diagrams rely on horizontal scroll.
- Animation interpolates color/opacity via CSS transitions and applies step position/scale discretely; there is no keyframe timeline or physics.
- Sandboxed HTML is intentionally deferred (NO-GO).
- No expand/fullscreen modal, SVG export/copy-source control, or playback-speed selector was added; controls stay contextual (animation step controls only). This avoids oversized toolbars but limits advanced export.
- `g` text inheritance props are allowed; other SVG inheritance/advanced styling remains intentionally restricted.
- Preview component/spec limits were raised to 80 components / 32 KiB; very large previews still fail safely.
- Light/dark appearance, diagram readability, animation timing, plot legibility, and preview aesthetics are **PENDING OWNER VISUAL**.
- The full-suite `admin-pagination-db` failure is load-sensitive and passes in isolation.

## 23. Manual verification prompts

Run in normal chat, then repeat in Compare Mode with two tool-capable models:

1. `Visualisasikan bagaimana request melewati Cloudflare, Nginx, application server, dan AI inference gateway.` — check node labels, arrows, spacing, light/dark, narrow column scroll.
2. `Buat segitiga siku-siku interaktif dengan input alas dan tinggi, hitung hipotenusa dan luas.` — change both inputs; geometry, hypotenuse, and area update immediately.
3. `Visualisasikan binary search langkah demi langkah sebagai animasi array.` — play/pause, prev/next, reset, active highlight; check reduced-motion behavior and that leaving the viewport pauses.
4. `Visualisasikan pengaruh koefisien fungsi kuadrat terhadap grafiknya.` — change coefficients; curve and axes update; check gaps for invalid values.
5. `Visualisasikan lifecycle streaming response AI dari browser ke app server ke model provider dan kembali.` — check lifelines, request/stream/return arrows, labels.
6. `Buat preview landing page SaaS minimalis dengan navigasi, hero, dan pricing.` — confirm it looks like a distinct product style while chat chrome stays ZonaLLM.
7. `Jelaskan cara kerja binary search, tampilkan animasi langkahnya, dan beri kuis singkat.` — confirm Markdown → animation → quiz order and independent state.
8. In Compare Mode ask two models for different visualizations; confirm no id collisions or shared animation state.
9. Ask for an unsafe or malformed visualization if possible; confirm Markdown remains and at most one restrained fallback appears; no raw SVG/JSON leaks.
10. Refresh/reopen the conversation; confirm visualizations restore in order and animation starts paused at step 1.
11. Ask an ordinary text-only question; confirm no visualization, no extra toolbar, and no heavy rendering.

## 24. Integration points for G5

- **Visual part kind**: `ResponsePart` (`visual` / `visual-fallback`) and `normalizeResponseParts` are the persistence/streaming seams; new visual kinds belong in `visual-schema.ts` + `VISUAL_REGISTRY` (one switch, not per-topic components).
- **SVG**: `svg.ts` owns the allowlist, limits, viewBox normalization, namespacing, and paint/ref resolution. New elements/props must be added to the schema, `ELEMENT_PROPS`, and `SvgCanvas`.
- **Diagrams**: `diagram.ts` exposes layout helpers; `visual-schema.ts` validates graph refs. A future layout engine can replace `layoutDiagram` without changing specs.
- **Animation**: `animation.ts` is pure; `AnimationView` is the playback seam (interval, visibility, reduced motion). Persist only step specs, never timers.
- **Math**: `calc.ts` exports the restricted evaluator (now incl. `sqrt`); `PlotView` is the sampling seam. G5 can reuse the evaluator for other scientific visuals.
- **Prompts/tools**: `visual-prompt.ts`, `visual-tool.ts`, `prompt.ts`, and `capability.ts` build native/fenced guidance; reconcile `capabilities.tools` with behavioral evidence in G5 before enabling GenUI for flagged-false models.
- **Sandboxed HTML**: if revisited, it needs a dedicated sanitizer, strict iframe sandbox/CSP, payload limits, and an explicit interaction bridge; keep it separate from the declarative renderer.
- **Persistence**: no migration is needed for new visual kinds; keep versioned source specs, never rendered DOM.

## Final decision

**PASS** for G4: declarative SVG, structured flow/sequence/ER diagrams, bounded animation, function plots, interactive SVG bindings, advanced preview tokens, ordered visual parts, SSE/persistence/Compare integration, security limits, fixtures, typecheck, lint, build, and the verified real-inference paths (`cx/gpt-6.2-sol`, `cx/gpt-6.1-sol`, `gh/gpt-4.1` partial).

**PARTIAL / NOT VERIFIED** for model coverage beyond the sample; **PENDING OWNER VISUAL** for appearance/readability/feel; **NO-GO / INTENTIONALLY DEFERRED** for sandboxed HTML. G5 was not started.
