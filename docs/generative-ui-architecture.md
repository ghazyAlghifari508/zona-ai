# ZonaLLM Generative UI Architecture

Final reference for the G1–G5 Generative UI system. Source files remain authoritative; this document explains the contracts and extension points.

## 1. Response content representation

Assistant responses are an ordered list of `ResponsePart` values (`src/lib/generative-ui/parts.ts`):

- `text` — Markdown, rendered by the existing G1 `MarkdownContent`.
- `ui` — a validated `GenerativeUiSpec` rendered by `GenerativeUiPart`.
- `ui-fallback` — restrained fallback when a UI spec is rejected or duplicated.
- `visual` — a validated `VisualizationSpec` (`svg`, `diagram`, or `animation`).
- `visual-fallback` — restrained fallback for a rejected visual spec.

Parts keep their emitted position, so Markdown can appear before, between, and after visualizations. Ids are stable (`text-<n>`, `ui-<specId>`, `visual-<specId>`, `fallback-<n>`, `visual-fallback-<n>`). `AssistantContent` is the single renderer used by normal chat and Compare Mode.

## 2. Streaming integration

- Native tool calls: `render_zona_ui` and `render_zona_visual` are streamed through `createGenerativeUiSseStream` (`ui-spec`/`ui-fallback`, `visual-spec`/`visual-fallback`, `text-delta`).
- Structured-text models: fenced `zona-ui` / `zona-visual` blocks are parsed by `parseResponseParts`; unclosed fences remain pending and never leak raw JSON/SVG.
- Validation completes before a part is emitted. Invalid or duplicate specs become one fallback part while surrounding Markdown remains.
- The approved A2 Elastic Wave is the only loading indicator. There is no per-visualization loading animation and no artificial delay.
- Compare Mode uses the same part types and SSE events per generation.

## 3. Component catalog and registry

`catalog.ts` is the single catalog (29 G3 component types plus the three visual kinds). `GENERATIVE_UI_REGISTRY` maps each G3 type to one trusted React primitive; `VISUAL_REGISTRY` is a three-way switch for `svg`, `diagram`, and `animation`. There is no per-illustration component or second registry.

## 4. Schema versioning

- `GENERATIVE_UI_VERSION = 1` and `VISUALIZATION_VERSION = 1`.
- Every node/props object is strict Zod; unknown props, types, children, and actions are rejected.
- Semantic validation checks unique ids, state refs, types, actions, expression refs/cycles, diagram refs, animation targets, and SVG refs.
- Persisted parts are re-validated on hydration. Unsupported versions or malformed parts return `null` so the message falls back to raw content. Bump the version only for breaking changes; additive fields stay within version 1.

## 5. Model capabilities and generation strategy

`selectGenerativeUiStrategy` (`capability.ts`) is evidence-driven:

1. `plain-markdown` for missing/failed/low-confidence entries, artifact skills, and the known weak `nemotron-3.5-lightning` model.
2. `native-tools` when `capabilities.tools` is true or the model is in the probe-verified tool-calling set (`docs/model-capability-probe.md`), even when the gateway flag is false.
3. `structured-text` when structured output is flagged.
4. `plain-markdown` otherwise.

The 7 environment-blocked registry models are never labeled unsupported; they fail at the provider boundary. No pricing, classification, or entitlement data is changed. Model identity is preserved from the user's selection.

## 6. State and action architecture

`GenerativeUiPart` owns one state map initialized from `spec.initialState`, derives values locally, and exposes `dispatch`. Allowlisted actions are `setState`, `toggleState`, `resetState`, and `copyText`. The reducer rejects missing paths and type mismatches; `acceptGenerativeUiUpdate` enforces 30 updates/second.

Specialized components (checklist, quiz, table sort/filter/selection, chart hover) keep local state inside the same part boundary. Animation step/play state lives in `AnimationView`; the expanded viewer never creates a second instance. State is session-only and isolated by `storageKey` + part id, so messages, Compare columns, and regenerations cannot share state.

## 7. Safe calculation support

`calc.ts` is a pure, React-free evaluator over strict expression trees: literals (numbers or finite numeric strings), refs, binary arithmetic, `round`, `abs`, `sqrt`, `percent`, comparisons, boolean logic, conditional (`consequent`/`alternate`), aggregation, and number/currency/percent formatting. No `eval` or `new Function`.

Limits: depth 12, 60 nodes per expression, 300 total, 12 derived keys, 12 aggregate operands, exponent ≤ 12. Missing refs, division by zero, negative `sqrt`, and non-finite results fail closed; text shows `—`. G4 `Plot` and G5 presentation reuse the evaluator.

## 8. Custom SVG and diagrams

- SVG is a declarative element tree (`svg.ts`): allowlisted elements (`g`, shapes, `text`/`tspan`, `defs`, `clipPath`, `marker`, gradients, `stop`), per-element prop allowlists, local-only `#id` refs, safe colors, structured transforms, 4-number view boxes, and namespaced ids per part.
- Interactive SVG is the G3 `Svg` component; props bind to state/derived values through the existing reducer. Paint is re-validated at runtime.
- Diagrams are structured `flow`/`sequence`/`er` specs laid out by `diagram.ts` and rendered by `DiagramView`. Mermaid remains for PRD Markdown only; it is not used in GenUI.
- `Plot` samples a restricted expression with free variable `x` and coefficient refs to state/derived values.

## 9. Animation architecture

`animation` visual specs pair an SVG document with bounded steps (`active` ids + numeric/color overrides). `animation.ts` holds pure navigation/merge helpers. `AnimationView` is trusted React logic: play/pause interval, prev/next/reset, active highlight, CSS transitions, `IntersectionObserver` pause offscreen, and reduced-motion autoplay/transition suppression. No animation framework and no AI scripts.

## 10. Adaptive presentation and container-aware rendering

`presentation.ts` computes a policy per visualization type from the measured container width:

- **Inline**: natural full-width presentation.
- **Compact**: reflow (no global scale): G3 `Row` stacks, `Grid` becomes one column, gaps/padding tighten, legends wrap, options stack, tables scroll locally. Policy thresholds are 480–720px depending on type.
- **Expanded**: a shared overlay viewer for complex diagrams, dense charts, large SVG, animations, quizzes, calculators, and previews.

`ExpandableVisualization` measures its wrapper with one `ResizeObserver` and renders a small contextual “Perbesar” control only when the policy allows expansion. Charts/plots keep their own width observer for accurate dimensions; `VirtualViewport` uses one observer for preview scaling. Container queries (`@container`, `@sm:`, `@lg:`) drive G3 grids and the virtual preview viewport.

## 11. Compare Mode policies

The existing 2-column desktop grid is preserved for 2–4 models (4 models form 2×2; there is no 3/4-column layout). Columns have a **520px practical minimum** (`md:grid-cols-[repeat(2,minmax(520px,1fr))]`); the comparison region scrolls horizontally when space is insufficient instead of compressing columns. Cards use natural independent heights (`items-start`, no `h-full`) up to their existing max height, with the existing reading-mode toggle for overflow. Model interactions remain isolated.

## 12. Expanded viewer

`ExpandableVisualization` keeps the visualization in one React fiber tree and portals the expanded panel/backdrop into a stable body-level host (the host element is moved from the inline wrapper to `document.body` while expanded). This avoids `content-visibility: auto` paint containment on `.message-row-contain` clipping fixed descendants in normal chat while preserving state and avoiding duplicate animation loops. It provides:

- `role="dialog"`, `aria-modal`, focus on open, focus restoration on close, Escape dismissal, backdrop click, Tab trap, and body scroll lock.
- Contextual controls only: close, zoom in/out/reset for zoomable SVG/diagrams, viewport selection for previews, and the existing animation controls inside the same instance.
- Model identity text when provided by `ModelColumn`/`MessageList`.
- Inline height reservation while expanded to avoid conversation scroll jumps; no browser chrome or device frame.

## 13. Virtual viewport strategy

A G3 `Container` may declare `viewport: 'desktop' | 'tablet' | 'mobile' | {width, height}` (240–1920 × 200–4000). `VirtualViewport` renders children at the logical width inside a nested `@container`, scales proportionally to fit the column, clips overflow, and marks the preview `inert` when the scale is below 0.55 so tiny controls are not presented as fully interactive. The expanded viewer can switch desktop/tablet/mobile without regenerating or resetting tab/settings state; closing restores the intended viewport.

## 14. Interaction state preservation

Because the expanded viewer changes only the panel’s positioning classes, the visualization React tree is never remounted. Quiz question/answers, checklist completion, calculator inputs, table filters, preview tabs, and animation step/playback remain in the same instance across expand/close and viewport switches. No duplicate timers or handlers are created.

## 15. Security boundaries

- No AI-generated JavaScript, HTML, iframe, raw SVG markup, arbitrary CSS, URLs, cookies, tokens, network requests, or account/credit/admin actions.
- Strict Zod + recursive forbidden-key scan (`__proto__`, `constructor`, `prototype`, `className`, `style`, `href`, `src`, `dangerouslySetInnerHTML`, `__html`, `on*`) + element/prop allowlists + semantic ref/type/cycle checks.
- SVG refs are local and namespaced; paint is runtime-validated; path/point data is character-restricted.
- Animation/zoom/viewport dimensions are bounded. Expanded viewer controls are trusted React buttons; no DOM injection.
- Sandboxed HTML previews are **NO-GO / deferred**; CSP and security headers are unchanged.
- Fallback errors are restrained text without stack traces or raw payloads.

## 16. Persistence behavior

`generation_runs.content_parts` (jsonb, nullable, migration `0026_old_prima.sql`) stores validated source parts. `generation_runs.content` and `messages.content` remain the raw text for copy and legacy rendering. No state, animation frames, resize data, or expanded-view state is persisted. Expanded view is viewing state only. Interaction state is session-only; refresh restores the initial spec. Pre-G1 conversations and G1/G2 messages remain compatible.

## 17. Performance considerations

- No new runtime dependencies in G1–G5 beyond the existing KaTeX/Mermaid stack (Mermaid remains code-split and is not used by GenUI).
- G5 client JS grew ~9.7 KB raw (~0.18%) over G4; CSS grew ~478 B. Text-only chats do not execute visualization renderers or create observers.
- One presentation observer per visualization; charts/virtual previews add one dimension observer only where real measurements are needed. Animation playback pauses offscreen and never autoplays for reduced-motion users.
- Historical animations do not auto-run unless the spec sets `autoPlay`; playback is user-driven otherwise.
- Runtime CPU/memory/latency is **NOT VERIFIED** (no browser profiling performed).

## 18. Known limitations

- Model compatibility is sampled, not exhaustive; 7 registry models are environment-blocked.
- No sandboxed HTML previews.
- SVG is declarative (no filters, masks, `use`, textPath, external fonts).
- Diagram layout is layered/sequence/ER, not a general graph optimizer; dense diagrams may cross edges.
- Animation interpolation is CSS transitions for color/opacity plus discrete step transforms; no keyframe timeline.
- Expanded viewer does not provide fullscreen/export/SVG download controls.
- Visual quality, spacing, contrast, and readability are pending owner visual verification.

## 19. Adding a future trusted component

1. Add the prop schema and node type to `schema.ts` (`GENERATIVE_UI_COMPONENT_TYPES`, union, `generativeUiNodeSchema`, semantic checks).
2. Add a catalog entry in `catalog.ts` (usage, description, actions, bindings) — prompt/tool text updates automatically.
3. Implement a trusted React primitive in `registry.tsx` (or a dedicated module) with fixed classes and explicit narrowing; add the switch case in `GenerativeUiPart`.
4. Add fixtures for schema rejection, state/derived bindings, rendering, and isolation. Update limits only with justification.

For a new visualization kind, add a schema to `visual-schema.ts`, a policy in `presentation.ts`, a renderer in `visual/`, and the `VisualizationPart` switch; do not create a parallel registry.

## 20. Unsupported-model fallback

Models without verified tool/structured evidence receive only ordinary Markdown instructions and no GenUI tools (`plain-markdown`). Structured-text models receive fenced `zona-ui`/`zona-visual` guidance without tool schemas. Malformed or unsupported output becomes a single fallback line; valid Markdown and other parts remain. One model's failure never affects another Compare column.

## 21. Deployment requirements

- Browser-side rendering only; no new servers, workers, Chromium, paid services, or environment variables.
- Migration `0026_old_prima.sql` (nullable `generation_runs.content_parts`) is additive; the existing deploy migration step applies it. No G3–G5 migrations.
- Existing build (`bun run build`) and Altare image workflow are unchanged. No CSP/Cloudflare/9Router changes.
- Post-deploy checks: open a conversation, generate a mixed response, open/close the expanded viewer, switch Compare columns, refresh history, and confirm no console/CSP errors.
- Rollback: redeploy the previous image digest; the nullable column is backward-compatible and requires no rollback migration.
