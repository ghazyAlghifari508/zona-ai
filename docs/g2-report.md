# G2 — Generative UI Engine Report

**Date**: 2026-12-25
**Branch**: `main`, base commit `092c184`
**Code commits**: `4b6e19c`, `01c6b6f`
**Decision**: **PASS** for the engine, validation, streaming, persistence, Compare Mode isolation, and proof-of-concept fixtures. Model compatibility is **PARTIAL / NOT VERIFIED** outside the sampled models documented below. Owner-side visual verification is still required.

Classifications used in this report:

- **IMPLEMENTED** — source-level implementation, typechecked and linted.
- **FIXTURE-VERIFIED** — deterministic unit/integration test.
- **INFERENCE-VERIFIED** — bounded request against the real 9Router gateway.
- **PENDING OWNER VISUAL** — light/dark appearance, spacing, and feel.
- **NOT VERIFIED** — no evidence in this environment.

---

## 1. G1 readiness assessment

G1 is complete at `092c184`. The following were read and verified before starting:

- `src/components/chat/MarkdownContent.tsx` — `react-markdown` 10, GFM, math, sanitize, KaTeX, highlight, stable module-level component map.
- `src/components/chat/TypingDots.tsx` and `.elastic-dots` — approved A2 Elastic Wave, unchanged.
- `src/components/chat/ModelColumn.tsx` and `MessageList.tsx` — the two assistant render paths.
- `src/lib/ai/system-prompt.ts` — `BASE_TONE` + skill guides.
- `src/lib/ai/multiplex.ts`, `src/server/core/chat.ts`, `src/lib/ai/artifact-stream.ts` — SSE contracts and settlement.
- `src/lib/db/schema.ts`, `src/server/core/messages.ts`, `src/lib/utils/conversation-hydration.ts` — persistence and restoration.
- `src/lib/models/types.ts`, `catalog-contract.ts`, `modelCatalog`, `modelSettings` — capability evidence.

No G1 blocker was found. The Markdown renderer, Elastic Wave, composer, model selector, and Compare Mode layout were not redesigned.

## 2. JSON Render evaluation and architectural decision

Evaluated `@json-render/core` and `@json-render/react` at the current npm version `0.24.0` through Context7 and the npm registry:

- React 19 peer support (`^18 || ^19`) and Zod 4 (`^4.3.6`) are compatible with this repo (React 19.2.8, Zod 4.4.3).
- Spec format is a flat `{ root, elements }` map; rendering requires `StateProvider`, `VisibilityProvider`, `ActionProvider`, and `Renderer`.
- Streaming is a JSONL RFC-6902-style patch compiler (`createSpecStreamCompiler`), a second protocol alongside the repo's SSE event contract.
- It provides catalog validation, expressions (`$state`, `$cond`, `$computed`, `$template`), visibility, repeat expansion, and action gating.
- Core unpacked size is ~1.47 MB; React package ~0.62 MB. It would add a second catalog/registry/provider stack next to the existing React + Zod + design-token layer.

**Decision: implement a lightweight engine on React + Zod.**

Reasons:

- ZonaLLM needs ordered **response parts** (Markdown → UI → Markdown), not a whole-response dashboard spec. JSON Render would still require a custom part splitter, prompt, persistence, and SSE event, so most integration work remains.
- Its JSONL patch protocol does not fit the existing single-generation SSE contract; adding it would create two stream protocols and two persistence shapes.
- The repo already has the exact primitives needed: Zod at every boundary, React 19, `src/components/ui/button.tsx`, and design tokens. The engine is ~1,200 lines across schema/catalog/parser/state/registry.
- No competing GenUI framework was installed. No new dependency was added.

Trade-offs accepted: no JSON Render expression language, no JSONL patch streaming, and no external catalog tooling. G2 only needs the minimal state/action subset; G3 can extend the same schema.

## 3. Final Generative UI engine architecture

```
assistant text / native tool calls
        │
        ├── response parts parser (text + ```zona-ui fallback + ui-fallback)
        ├── AI content assembler (text / tool-call / text)
        ▼
ResponsePart[]  (text | ui | ui-fallback)
        ▼
AssistantContent ── MarkdownContent (G1, unchanged)
        │            └── GenerativeUiPart
        │                  ├── schema-validated spec
        │                  ├── local state reducer
        │                  └── catalog registry → trusted React primitives
        ▼
generationRuns.content_parts (jsonb, nullable)
```

Normal chat and Compare Mode both render `AssistantContent`. The G1 Markdown renderer is the text renderer. The Elastic Wave remains the only waiting indicator.

## 4. Response content representation

`src/lib/generative-ui/parts.ts`:

```ts
type ResponsePart =
  | { kind: 'text'; id: string; text: string }
  | { kind: 'ui'; id: string; spec: GenerativeUiSpec }
  | { kind: 'ui-fallback'; id: string }
```

- Stable ids: text parts use `text-<n>`; UI parts use `ui-<spec.id>`; fallback parts use `fallback-<n>`.
- `parseResponseParts(content, { streaming })` returns `{ parts, pending, rejected }`.
- While streaming, an unclosed `zona-ui` fence is `pending`: its contents are never emitted as text, so raw JSON cannot flash.
- A closed invalid/oversized/duplicate spec becomes a restrained `ui-fallback` part, preserving surrounding Markdown.
- `normalizeResponseParts(raw)` validates persisted parts and returns `null` for unsupported versions or malformed data, so hydration can fall back to parsing the raw content.
- Legacy rows have no parts and render through the same parser; plain Markdown is one text part.

## 5. Schema and validation strategy

`src/lib/generative-ui/schema.ts`:

- `version: 1` literal; unknown versions are rejected.
- Component nodes are a Zod discriminated union on `type`; every object is `.strict()`.
- Semantic validation walks the tree and checks:
  - unique node ids and unique spec id per message;
  - state keys referenced by bindings, visibility, and actions exist;
  - `setState` value type matches the initial state type;
  - `toggleState` and `Checkbox.bind` target booleans;
  - `Input.bind` targets a string;
  - allowed actions per component;
  - no children on leaf components;
  - depth and component count.
- A recursive key scan rejects `__proto__`, `constructor`, `prototype`, `dangerouslySetInnerHTML`, `__html`, `className`, `style`, `href`, `src`, and `on*` handlers before schema parsing.
- No CSS, HTML, URLs, `eval`, `new Function`, or dynamic code paths exist in the schema.

Explicit limits (`GENERATIVE_UI_LIMITS`):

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

## 6. Component catalog and registry

`src/lib/generative-ui/catalog.ts` defines, for every type: name, description, AI usage string, allowed children, allowed actions, and supported state bindings.

`src/components/chat/generative-ui/registry.tsx` maps each catalog name to a trusted React implementation. The renderer uses an explicit type-narrowed switch, so an unknown type cannot reach a component.

The catalog is also the single source for the compact AI prompt and tool description.

## 7. Supported foundational primitives

Layout: `Stack`, `Row`, `Grid` (1–3 columns), `Container`, `Divider`, `Spacer`.

Text: `Text`, `Heading` (levels 2–4), `Caption`, `Label`.

Interaction: `Button`, `Checkbox`, `Input`.

State/data: text bindings, boolean checkbox bindings, string input bindings, conditional visibility (`equals` / `notEquals`), validated state updates.

The full G3 collection (quiz, chart, calculator, checklist widget, UI preview) is intentionally absent.

## 8. State and interaction architecture

`src/lib/generative-ui/state.ts`:

- `createGenerativeUiState(spec)` initializes from `initialState`.
- `applyGenerativeUiAction` handles only `setState`, `toggleState`, `resetState`; `copyText` is handled by the button and does not mutate state.
- Invalid paths, type mismatches, and unknown actions leave state unchanged.
- `acceptGenerativeUiUpdate` enforces 30 state updates per second.
- State lives in `GenerativeUiPart` local React state, keyed by `storageKey:part.id` in `AssistantContent`. That isolates it by message/generation, model column, and component id.
- No module-level store, no cross-component writes, no database write per interaction.
- `copyText` uses `navigator.clipboard` with a guarded, best-effort call; it never reads cookies, tokens, storage, or app state.

## 9. AI generation strategy

Capability is read from the existing `modelCatalog` entry through `getEligibleModel`; no new capability flag was added.

`selectGenerativeUiStrategy` returns:

1. `native-tools` — `capabilities.tools` is true, `evaluationStatus` is not `failed`, confidence is not `low`.
2. `structured-text` — no tools but `capabilities.structuredOutput` is true, with the same evidence gate.
3. `plain-markdown` — everything else.

Native tools use the AI SDK `tool()` API with `render_zona_ui`, `stopWhen: isStepCount(4)`, `maxRetries: 0`, and a synthetic `execute` result so the model can continue writing Markdown after the component. This is one generation workflow, not a secondary AI request. No repair request is made when a spec fails validation: it becomes a fallback part and the run completes.

`structured-text` uses the fenced `zona-ui` protocol. It is the bounded fallback for models with structured output but no tool calling.

`plain-markdown` keeps the G1 behavior exactly.

Artifact skills (`checklist`, `prd-plan`, `agent-skill`) never receive GenUI guidance.

### Why native tools rather than `response_format: json_schema`

`docs/model-capability-probe.md` verified `json_schema` on all six sampled models. A whole-response JSON envelope, however, either buffers the response or requires a custom partial-object parser, and it cannot naturally interleave Markdown and UI at arbitrary positions. Native tool calls were verified on the same six models and preserve incremental Markdown with ordered component positions in one request. The fenced protocol remains for models without tools. This is a deliberate streaming/composition trade-off, not an unexamined omission.

## 10. Model compatibility findings

Evidence source: `docs/model-capability-probe.md` (6 models, 6 vendors, `max_tokens <= 200`, `temperature 0`):

- All 6 returned native `tool_calls` with valid JSON arguments.
- All 6 accepted `response_format: {"type":"json_schema", strict:true}` and returned parseable JSON.
- Streaming worked on all 6; Gemini and Tencent produced chunks without visible text in the sampled window.
- Tencent markdown was not verifiable within the 200-token budget.

Additional bounded probe run for this report (one request plus one continuation, `max_tokens <= 400`, model `openrouter/openai/gpt-6.2-sol`):

- The real `render_zona_ui` tool was called with a valid spec.
- The tool result was accepted and the model continued with `selesai`.
- `onFinish.content` preserved `text → tool-call → text` order.

Status:

- **INFERENCE-VERIFIED** for `openrouter/openai/gpt-6.2-sol` with the actual G2 tool.
- **PARTIALLY VERIFIED** for the other five probe models (tool calling and structured output, but not the G2 tool or multi-step continuation).
- **NOT VERIFIED** for every other model in the 1,482-model gateway list.
- Models without catalog tool/structured evidence remain plain Markdown by design.

## 11. Streaming integration

- Native-tool responses return a dedicated SSE stream (`src/lib/generative-ui/sse.ts`) with `text-delta`, `ui-spec`, and `ui-fallback` events. Raw tool arguments never enter the text stream.
- Normal chat and retry parse those events and assemble `contentParts` incrementally; Compare Mode does the same per generation.
- A `zona-ui` fence is hidden until it closes and validates. No incomplete spec is rendered.
- Completed UI parts are keyed by `storageKey:part.id`; subsequent text deltas do not remount them, so local state survives streaming.
- Multiple components keep their order and independent state.
- The Elastic Wave still derives from renderable content. A pending spec with no prior text leaves the indicator visible; the first text part or valid UI part removes it.
- No full-response buffering, no raw JSON flash, no duplicate components, no global loading indicator.

## 12. Persistence and history restoration

- Added nullable `generation_runs.content_parts jsonb`; migration `0026_old_prima.sql` is additive and non-destructive.
- `generationRuns.content` and `messages.content` remain the raw assistant text, so copy, model history, and legacy rendering are unchanged.
- On completion, the server validates and stores `ResponsePart[]`; artifact runs redact parts alongside content.
- `messages.ts` selects the column; `hydrateMessages` re-validates it and falls back to raw content when the version or shape is unsupported.
- Restored parts render through the same `AssistantContent`; initial component state is restored from the persisted spec.
- Interaction state is session-only. No checkbox, slider, or input update writes to the database.
- Retry creates a new message/generation and does not duplicate old parts.

## 13. Compare Mode compatibility

- Each generation resolves its own strategy and receives its own system prompt/tools.
- Each generation streams its own text and UI events; parts are stored on that generation run only.
- `ModelColumn` keys components by that generation's `storageKey`, so one model's state cannot reach another column.
- Unit tests cover two compare generations with different persisted specs and two independently toggled components.
- Narrow columns use wrapping layout, `min-w-0`, and a 2-column grid fallback for 3-column specs.
- Compare Mode layout, headers, stop/retry/rating controls, and reading mode were not redesigned.
- Unsupported models keep plain Markdown independently.

## 14. Security boundaries and resource limits

- No `eval`, `new Function`, dynamic import, HTML injection, or AI-generated JavaScript.
- No arbitrary CSS/class/style props; all rendering is trusted React with fixed classes.
- No URLs, network requests, backend calls, auth/cookie/secret access, account/credit/payment access, or admin access.
- Strict Zod validation before any render; recursive forbidden-key scan; payload/component/depth/text/state/update limits.
- Per-component error boundary; a thrown render error becomes `Komponen tidak dapat ditampilkan.` without a stack trace or raw schema detail.
- No CSP changes. No new infrastructure, worker, browser, or server-side Chromium.
- Specs are validated on the server before persistence and again on hydration/client receipt.

## 15. Dependency and bundle-size impact

No dependency added or removed. No JSON Render installation.

New client code is the engine (~1.2k lines), registry/primitives (~300 lines), and `AssistantContent` (~70 lines). It reuses React, Zod, the existing `Button`, `cn`, and design tokens. No new font, icon, animation, or syntax-highlighting package.

## 16. Proof-of-concept results

All examples use the real engine and are **FIXTURE-VERIFIED** in `tests/unit/generative-ui.test.tsx` (31 tests):

- **A — mixed content**: parser and renderer produce text → UI → text in order.
- **B — stateful component**: checkbox toggles conditional text locally, no AI request.
- **C — two independent components**: toggling A leaves B unchanged; compare generations keep separate specs.
- **D — invalid specification**: surrounding Markdown renders; one restrained fallback line appears; no throw.
- **E — history restoration**: persisted parts normalize, hydrate, and render through the same `AssistantContent`.
- **Streaming**: unclosed spec is pending and leaks no JSON; SSE encoder emits ordered text/UI events and rejects duplicates/invalid specs.
- **Compare isolation**: two persisted generations restore different component ids.
- **Capability strategy**: tools → native, structured output → fenced, failed/low → plain.

No public demo page or permanent dev route was added.

## 17. Modified files

New:

- `src/lib/generative-ui/{schema,catalog,parts,parts-state,state,capability,prompt,tool,sse,ai-content}.ts`
- `src/components/chat/AssistantContent.tsx`
- `src/components/chat/generative-ui/{GenerativeUiPart,registry}.tsx`
- `src/server/generative-ui.ts`
- `src/lib/db/migrations/0026_old_prima.sql` + snapshot
- `tests/unit/generative-ui.test.tsx`

Changed:

- `src/lib/ai/system-prompt.ts`, `multiplex.ts`, `generation-settlement.ts`
- `src/lib/db/schema.ts`
- `src/server/core/chat.ts`, `messages.ts`
- `src/components/chat/ModelColumn.tsx`, `MessageList.tsx`
- `src/lib/utils/conversation-hydration.ts`
- `src/routes/chat/$conversationId.tsx`
- `tests/unit/system-prompt.test.ts`
- `src/lib/db/migrations/meta/_journal.json`

Not changed: composer, model selector, Compare Mode layout, Elastic Wave, Markdown renderer, pricing/credits/entitlements, 9Router/Cloudflare/Altare, CSP.

## 18. Validation results

Run on 2026-12-25 from the repository root.

```text
$ bun x tsc --noEmit
(no output, exit 0)

$ bun x biome check ./src
Checked 300 files in 1332ms. No fixes applied.
Found 4 warnings.
```

The 4 warnings are the pre-existing `!important` declarations in the global reduced-motion block; no changed file adds one.

```text
$ bun run build
✓ built in 10.41s
[success] [nitro] You can preview this build using `npx vite preview`
```

Focused tests:

```text
$ bun x vitest run tests/unit/generative-ui.test.tsx tests/unit/system-prompt.test.ts
Test Files  2 passed (2)
     Tests  40 passed (40)

$ bun x vitest run tests/unit/conversation-hydration.test.ts \
    tests/unit/conversation-streaming-hydration.test.ts \
    tests/unit/conversation-cache-isolation.test.ts \
    tests/unit/compare-loading.test.tsx tests/unit/compare-streaming-guard.test.tsx \
    tests/unit/single-loading.test.tsx tests/unit/markdown.test.ts \
    tests/unit/markdown-sanitize.test.tsx tests/unit/message-actions.test.tsx \
    tests/unit/response-rating-hydration.test.ts tests/unit/compare-status.test.tsx
Test Files  11 passed (11)
     Tests  76 passed (76)
```

Full suite (after applying migration `0026_old_prima.sql` to the local database):

```text
$ bun x vitest run
Test Files  5 failed | 200 passed | 7 skipped (212)
     Tests  8 failed | 1565 passed | 72 skipped (1645)
  Duration  242.25s
```

Known pre-existing failures (7 tests, 4 files): `extract.test.ts` (R2 mock), `p3-cutover.test.ts` (registry), `auth-pages.test.tsx` (brand link), `payments-core.test.ts` (payments env). The eighth failure was `tests/integration/artifact-context.test.ts`, a PostgreSQL `deadlock detected` during parallel fixture insertion; it does not touch the changed modules and is load-related. The previously failing `chat.test.ts`, `compare.test.ts`, `performance.test.ts`, and `security.test.ts` all pass (38 tests) after the text-fallback fix and resolver relocation.

Note: migration `0026_old_prima.sql` was applied to the local database so integration suites could query the new nullable column. It is additive and non-destructive.

Bounded real-inference probes are recorded in section 10; they are not part of the automated suite.

## 19. Atomic commit hashes

| Commit | Message |
| --- | --- |
| `4b6e19c` | `feat(generative-ui): render validated mixed markdown and UI responses` |
| `01c6b6f` | `fix(generative-ui): keep text fallback and relocate capability resolver` |
| docs commit | `docs(g2): report generative UI engine and capability evidence` (this report) |

The probe files `docs/model-capability-probe.md` / `.json` are included in the docs commit, as authorized by the owner handoff.

## 20. Remaining limitations

- Native tool continuation was verified on one model (`gpt-6.2-sol`), not all 1,482 gateway models. Other models are NOT VERIFIED.
- `structured-text` remains a prompt-only fenced protocol for models without tools; it is gated by catalog evidence but is inherently less constrained than native tool calling.
- UI specs are rendered once closed and validated; there is no incremental partial-spec rendering. This is intentional to avoid remounting and unvalidated UI.
- Interaction state is session-only; a refresh restores the persisted initial state, not the user's last checkbox/input state.
- Only foundational primitives exist. Quiz, calculator, chart, checklist widget, and UI preview are G3.
- No custom SVG, Mermaid-in-GenUI, or HTML preview.
- Copy strips UI specs but does not serialize component state.
- Light/dark appearance, spacing in narrow Compare columns, and the copy/reset feel are **PENDING OWNER VISUAL**.
- One full-suite failure (`artifact-context.test.ts`) is a parallel PostgreSQL deadlock; it is not caused by G2 and passes in isolation.
- The local database now has migration `0026` applied; deployment environments must apply it before deploying this code.

## 21. Manual verification instructions

Run in normal chat, then repeat in Compare Mode with two models that the catalog marks tool-capable:

1. `Jelaskan perbedaan HTTP/1.1 dan HTTP/2 dalam 3 paragraf.` — must stay plain Markdown.
2. `Buat penjelasan interaktif: satu checkbox untuk menampilkan detail tambahan, dengan teks sebelum dan sesudah komponen.` — expect Markdown → component → Markdown; toggle works without a new request.
3. `Tampilkan dua komponen interaktif terpisah dalam satu jawaban.` — toggle one; the other must not change.
4. `Buat komponen dengan input nama dan tombol reset.` — type, reset, confirm initial state returns.
5. Ask for a component, then refresh the page — the component and its initial state must restore; surrounding Markdown must remain.
6. In Compare Mode, ask two models for a component — each column must show only its own component and state.
7. Send a prompt that produces an invalid/oversized spec if possible — valid Markdown must remain and one restrained fallback line may appear.
8. Confirm the Elastic Wave remains until the first text or valid component, and disappears without a second indicator.
9. Toggle dark mode and check text, borders, inputs, checkboxes, and buttons.
10. Confirm raw JSON never appears in the chat, including while streaming.

## 22. Integration points for G3

- **Schema extension**: add component types to `GENERATIVE_UI_COMPONENT_TYPES`, prop schemas, and the semantic switch in `src/lib/generative-ui/schema.ts`; bump `GENERATIVE_UI_VERSION` only for breaking changes.
- **Catalog**: add name, usage, allowed children, actions, and state bindings in `catalog.ts`; the prompt and tool description update automatically.
- **Registry**: add the trusted React implementation in `registry.tsx`; `GenerativeUiNodeView` requires an explicit case.
- **Expressions**: `state.ts` is the seam for a restricted derived-value mechanism; keep it allowlisted and validated, never `eval`.
- **Persistence**: `content_parts` already stores the versioned spec; G3 types need no new table unless interaction state becomes persistent.
- **Streaming**: `sse.ts` and `parts-state.ts` are the event/assembly seams for new part kinds.
- **Prompts**: `prompt.ts` builds native-tool and fenced guides from the catalog; capability selection is `capability.ts`.
- **Compare**: per-generation strategy/prompt and per-generation parts are already wired; new components inherit isolation.

## Final decision

**PASS** for the G2 engine: schema, validation, ordered parts, state isolation, streaming, persistence, Compare Mode isolation, security limits, typecheck, lint, build, and proof-of-concept fixtures all pass.

**PARTIAL / NOT VERIFIED** for model compatibility beyond the sampled evidence. **PENDING OWNER VISUAL** for appearance and interaction feel. G3 was not started.
