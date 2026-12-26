# G5.2 — Multi-Model Compatibility, Rich Response Reliability & Adaptive Generative UI Remediation

**Date**: 2026-12-27
**Environment**: local dev server `http://localhost:3000`, 9Router `http://localhost:20128/v1`, local Postgres, Chrome DevTools MCP (real browser).
**Scope**: G5.2 only (no R1/T1/V1). No deploy performed.

Statuses: **PASS**, **PARTIAL**, **BLOCKED**, **VERIFIED THROUGH ACTUAL INFERENCE**, **VERIFIED THROUGH SOURCE-CODE INSPECTION + UNIT TESTS**, **NOT VERIFIED**.

---

## 1. Confirmed root causes

| Defect | Root cause | Status |
| --- | --- | --- |
| GPT 4.1 / DeepSeek "Visualisasi tidak dapat ditampilkan." | `visualizationSpecSchema` animation `active`/`overrides` keys used lowercase-only `shortIdSchema` (`/^[a-z0-9][a-z0-9-]{0,31}$/`), while SVG element ids (`svgIdSchema`) allow uppercase/underscore (`/^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/`). A model spec with camelCase SVG ids (`lowT`, `midT`) passed SVG validation, then failed animation-target schema parsing → `visual-fallback` → the fallback line. Reproduced live with `zro-prod/zro/deepseek-v4.1-flash`; Zod issues were `animation.steps.N.overrides.lowT: invalid_key`. | **PASS** (fixed + live-verified) |
| Inline math raw LaTeX | `singleDollarTextMath: false` in `src/lib/chat/math.ts` means `$O(\log n)$` is never parsed. Additionally GPT 6 Luna emits `\(...\)`/`\[...\]` which `remark-math` does not parse at all (Markdown escapes `\(` → `(`). | **PASS** (fixed + live-verified) |
| Broken image reference | Markdown renderer had no `img` override: default `<img>` rendered arbitrary URLs (`https:` allowed by CSP), and the system prompt had no rule against inventing image URLs. | **PASS** (fixed + unit tests; not reproduced live) |
| MiMo raw tool-call leakage | No normalization existed for provider XML-like tool-call envelopes (`<tool_call>`, `<function=...>`, `<|tool_call|>`) in text parts. | **PASS (source + fixture tests)**; live MiMo **BLOCKED** (upstream 429) |
| Empty assistant response (Grok 4.7) | No silent-complete bug found in current code: `settleGeneration` already fails empty text + no renderable parts, and compare/single `onFinish` already fail+refund. Hardened: single-generation `onError` now logs structured category; client catch paths no longer show raw JS exceptions; `settleGeneration` covered for reasoning-only/tool-only. Stored Grok run was 29 chars (`Hi! How can I help you today?`), i.e. a valid short answer, not an empty-completion defect. | **PARTIAL** (hardened; not reproduced as app defect) |
| DeepSeek `Cannot read properties of undefined (reading 'headers')` | Could not be reproduced: direct SDK `streamText` + `toUIMessageStreamResponse` with custom `X-Generation-Id` headers succeeded on `zro-prod/zro/deepseek-v4.1-flash` and `cbai/deepseek-v4.1-flash`; no DB row or log contains the string; TanStack Start server-fn returns `Response` through the raw-response path intact. The user-visible leak vector was the chat route rendering `Error: ${err.message}` verbatim. | **PARTIAL** (contract hardened; original exception source not located) |

## 2. Local vs production revision

Not inspected (no `altr` production diagnostics in this pass; production untouched per scope). Local base commit `3a38f55`.

## 3. Provider and model compatibility findings

- `cx/gpt-6-luna` (native-tools strategy): real inference PASS — text + KaTeX (`\(...\)`, `$$...$$`) render correctly; negative control ("Halo.") stays plain text.
- `zro-prod/zro/deepseek-v4.1-flash` (native-tools strategy): real inference PASS — implicit binary-search prompt produced a valid `render_zona_visual` animation that now renders (Putar/Langkah controls), no fallback.
- `gh/gpt-4.1`, `gcli/grok-4.7`: shared code path fixed and covered by unit tests; **not** re-tested live in this pass (source-inspection + unit evidence only).
- `tokenharbor/mimo-v2.6-flash:free`: **BLOCKED** upstream (gateway 503 wrapping 429 "Free allowance isn't available"). Live testing skipped per owner directive; handling verified deterministically by fixtures.

## 4. Broken image remediation

- `src/lib/chat/image-policy.ts` (`isAllowedImageSrc`): only absolute `http:`/`https:` URLs; rejects `javascript:`, `data:`, `file:`, relative paths, and internal/loopback/private hosts (`localhost`, `127.x`, `0.0.0.0`, `10.x`, `172.16–31.x`, `192.168.x`, `169.254.x`, `[::1]`, `.local`, `.internal`, `.localhost`, `.lan`).
- `MarkdownContent.tsx`: `SafeImage` override with `onError` state; rejected/unavailable images render a small bordered inline note carrying alt text (`data-testid="unavailable-image"`), no broken icon, no oversized card. Allowed images keep `max-w-full h-auto`, lazy/async decoding, `referrerPolicy="no-referrer"`.
- CSP unchanged; no server-side image proxy added.
- System prompt `BASE_TONE`: forbids inventing image URLs, claiming image retrieval, referencing internal assets/fake ids; prefers text/table/chart/SVG/diagram/interactive visuals.
- Tests: `tests/unit/markdown-images.test.tsx` (policy matrix + render fallback + error fallback + allowed image).

## 5. Inline and block math remediation

- `src/lib/chat/inline-math.ts` (`normalizeInlineMath`): line/fence-aware preprocessor that runs before `remark-math`, skips fenced code blocks and inline code spans, and converts:
  - `\(...\)` → `$$...$$` inline (unambiguous, always);
  - `\[...\]` → display `$$` block (unambiguous, always);
  - `$...$` → `$$...$$` only when the guarded heuristic passes (non-space boundaries, no newline, length ≤ 200, math signal `\ ^ _ = < > / + * ( ) { } |`, contains a letter/backslash or arithmetic digits; single letters allowed); currency like `$5 dan $10`, `$5-$10` left untouched.
- `$$...$$` unchanged; `singleDollarTextMath: false` retained.
- Edge case 1 — nested delimiters inside math spans: KaTeX rejects `\(`, `\)`, `\[`, `\]` in math mode, so inside an existing `$$...$$` (or normalized `$...$`) span the preprocessor rewrites nested `\(`→`(`, `\)`→`)`, `\[`→`[`, `\]`→`]`. `$$a \(b\) c$$` → `$$a (b) c$$` and renders without KaTeX errors.
- Edge case 2 — display math placement: a `\[...\]` that occupies its own line (optionally after list/blockquote markers) becomes an indented `$$` block that keeps list and blockquote structure; a mid-line `\[...\]` becomes `$$inner$$` inline so no blank lines split the surrounding block. `- \[E=mc^2\]` stays inside the list item; `> \[a^2+b^2=c^2\]` stays inside the blockquote.
- The normalizer is idempotent (`normalizeInlineMath(normalizeInlineMath(x)) === normalizeInlineMath(x)`) and returns immediately when no `$`, `\(`, or `\[` is present.
- System prompt math line: inline may use `\(...\)` or `$$...$$`; display uses `\[...\]` or `$$` on own lines; single `$` is never a delimiter.
- Tests: `tests/unit/markdown.test.ts` (guarded `$...$`, currency, code span/fence preservation, `\(...\)`, `\[...\]`, nested delimiters, list/blockquote placement, idempotence).
- Live: GPT 6 Luna `\(n\)`, `\(O(n)\)`, `\(\log_2 n\)` rendered as KaTeX in a fresh conversation (`baebdbf6-…`); stored content still contains `\(...\)` so restored history renders identically.

## 6. Raw tool-call handling

- `src/lib/generative-ui/tool-call-leak.ts` (`stripLeakedToolCallMarkup`): fence-aware, inline-code-masked removal of `<tool_call>`, `<tool_calls>`, `<tool_use>`, `<function_call>`, `<function_call(s)>`, `<function=name>…</function>`, `<invoke>`, common tool-named blocks, and `<|…|>` special tokens. Legitimate prose (`Array<string>`), fenced XML examples, and inline-code `` `<tool_call>` `` are preserved.
- Applied in `buildResponsePartsFromAiContent` (native AI content) and `parseResponseParts` (structured-text responses).
- Unsupported native `tool-call` events are ignored (never executed, never emitted as text) — unchanged behavior.
- Tests: `tests/unit/generative-ui.test.tsx` `leaked provider tool-call markup` block.

## 7. Empty response handling

- `settleGeneration` retained: `finishReason === 'error'`, null finish, empty text without renderable parts → `failed`; tests extended for `length`/`tool-calls` with reasoning-only/tool-only.
- Single generation `onFinish` fails+refunds when no final text and no renderable parts; added structured `inference.empty_response` log with category (`provider_failure` / `truncated` / `invalid_model_output`).
- Single generation `onError` now logs `{ stage: 'provider', modelId, generationId, category: 'provider_failure' }` and settles failed+refund (was log-only).
- Client catch paths map errors through `humanizeGenerationError` (no raw JS exceptions); empty stream still shows `ERR-001` with retry.

## 8. DeepSeek runtime exception remediation

- `chat.ts` single response construction: `toUIMessageStreamResponse`/`toTextStreamResponse` result is validated with `instanceof Response`; falls back to `createTextStreamResponse` when absent; header mutation guarded; any exception after stream creation is caught, logged (`stage: 'response_contract'`, `category: 'runtime_exception'`), settled failed with refund, and returned as `ERR-001`.
- Client never renders raw `err.message` (all catch paths use `humanizeGenerationError` or authored copy).
- Original `reading 'headers'` source remains unconfirmed (see §1).

## 9. Adaptive visualization implementation

- `prompt.ts` `INTENT_GUIDE`/`TOOL_GUIDE`/`TEXT_GUIDE` and `visual-prompt.ts` `GUIDE`: the model decides during normal inference whether a visual materially improves understanding — no trigger words, no keyword routing, no classifier request. Includes implicit examples (binary search shrinking range, neural network layers, database index lookup, compound interest curve, sine/cosine unit circle, browser request lifecycle), negative controls (greetings, short facts, translations, text-only requests stay plain), and quality rules (visual must show the mechanism; no generic labeled boxes; mark illustrative data).
- Existing security boundaries, schema validation, and registries unchanged.

## 10. Explicit visualization test results

- DeepSeek V4.1 Flash implicit binary-search prompt → valid animation rendered with controls: **VERIFIED THROUGH ACTUAL INFERENCE** (fresh conversation `1b20e158-…`).
- Explicit prompts not separately exercised in this pass; covered by G5.1 evidence and unchanged renderers: **NOT VERIFIED (this pass)**.

## 11. Implicit visualization test results

- `cx/gpt-6-luna` + "Kenapa binary search lebih cepat daripada linear search?" → text explanation with KaTeX; no visual in that sample (model choice; bounded attempt 1): **PARTIAL** (text+math PASS; visual not produced on this sample).
- `zro-prod/zro/deepseek-v4.1-flash` + same prompt → text + valid animation: **VERIFIED THROUGH ACTUAL INFERENCE**.

## 12. Negative-control results

- `cx/gpt-6-luna` + "Halo." → "Halo! Ada yang bisa saya bantu?" plain text, no visual: **VERIFIED THROUGH ACTUAL INFERENCE** (fresh conversation `fe069bc6-…`).
- Other negative controls (translation, short arithmetic, explicit text-only) not run in this pass: **NOT VERIFIED**.

## 13. Actual model identifiers tested

- Live: `cx/gpt-6-luna`, `zro-prod/zro/deepseek-v4.1-flash`.
- Source/unit only: `gh/gpt-4.1`, `gcli/grok-4.7`, `tokenharbor/mimo-v2.6-flash:free` (MiMo live BLOCKED upstream 429).

## 14. Fresh-conversation retest evidence

| Scenario | Conversation | Result |
| --- | --- | --- |
| GPT Luna implicit binary search + math | `baebdbf6-42a4-4969-a9e1-00cece6ef03c` | `\(...\)` rendered as KaTeX; no raw LaTeX; console clean |
| DeepSeek implicit binary search + animation | `1b20e158-aae2-48d8-94d6-2bb762f9c61c` | animation rendered (Putar/Langkah), no fallback |
| GPT Luna negative control "Halo." | `fe069bc6-f5d2-488e-88dc-aadecdb83886` | plain greeting, no forced visual |

## 15. Compare Mode regression results

Not re-run in this pass (shared `AssistantContent`/SSE paths covered by unit suites): **NOT VERIFIED**.

## 16. Remaining limitations

- DeepSeek `reading 'headers'` root cause not reproduced; contract hardened only.
- MiMo live verification blocked upstream; markup stripping verified via fixtures.
- Grok empty-response defect not reproduced; current code already settles empty runs as failed.
- GPT 4.1/Grok live compatibility not re-verified (source + unit only).
- GPT Luna did not emit a visual on the sampled implicit prompt (model nondeterminism, bounded attempts).
- `bun x biome check ./src` currently reports 1 error + 4 warnings in R1-owned files (`src/components/chat/ModelSelector.tsx` formatting, `src/styles/app.css` `!important`), untouched by G5.2; all G5.2-touched files pass biome clean.

## 17. Modified files

`src/lib/generative-ui/svg.ts`, `src/lib/generative-ui/visual-schema.ts`, `src/lib/chat/inline-math.ts` (new), `src/components/chat/MarkdownContent.tsx`, `src/lib/chat/image-policy.ts` (new), `src/lib/ai/system-prompt.ts`, `src/lib/generative-ui/tool-call-leak.ts` (new), `src/lib/generative-ui/ai-content.ts`, `src/lib/generative-ui/parts.ts`, `src/routes/chat/$conversationId.tsx`, `src/server/core/chat.ts`, `src/lib/utils/server-log.ts`, `src/components/chat/generative-ui/visual/VisualizationPart.tsx`, `src/lib/generative-ui/prompt.ts`, `src/lib/generative-ui/visual-prompt.ts`, tests: `tests/unit/generative-ui-g4.test.tsx`, `tests/unit/generative-ui.test.tsx`, `tests/unit/markdown.test.ts`, `tests/unit/markdown-images.test.tsx` (new), `tests/unit/system-prompt.test.ts`, `tests/unit/generation-settlement.test.ts`, `docs/g52-report.md` (new).

## 18. Validation commands and results

```
bun x tsc --noEmit                         → exit 0
bun x biome check <20 touched files>       → 0 errors
bun x biome check ./src                    → 1 error + 4 warnings, all in R1-owned files (ModelSelector.tsx, app.css)
bun x vitest run <10 focused suites>       → 10 files, 185/185 passed
  generative-ui, generative-ui-g3/g4/g5, markdown, markdown-images,
  markdown-sanitize, system-prompt, generation-settlement, error-display
```

## 19. Atomic commit hashes

- `66cf3b8` fix(generative-ui): align animation target id schema with SVG ids
- `197a090` fix(markdown): render guarded single-dollar inline math without touching currency or code
- `94577a8` fix(markdown): support LaTeX paren delimiters and guarded single-dollar math
- `8814344` fix(markdown): keep inline math normalizer idempotent and escape-safe
- `7ec1fe6` fix(markdown): validate image sources and degrade unavailable images
- `aa02c0e` fix(generative-ui): strip leaked provider tool-call markup from text
- `417a2e2` fix(chat): surface concise errors and never complete empty generations silently
- `9cd4343` fix(chat): harden stream response contract and add structured generation diagnostics
- `7fd011d` feat(generative-ui): instruct models to choose visuals adaptively with meaningful compositions

(Other workers' commits interleaved: `a1bf254`, `9e8ed2f`, `d6c0700`, `36016b2`, `bd967e5`, `ce2c265` — not G5.2.)

## 20. Production deployment prerequisites

No schema migration, no new env vars, no CSP change. Existing build/deploy workflow applies. Post-deploy checks: math delimiters (`\(...\)`, `\[...\]`, `$...$`, `$$...$$`), animation validation with camelCase ids, unavailable image fallback, implicit visualization prompt, negative control.
