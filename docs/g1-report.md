# G1 - Rich Text & Streaming Experience Report

**Date**: 2026-12-25
**Branch**: `main`, base commit `27eea23`
**Decision**: **PASS** - source, typecheck, lint, build, and tests verified locally.
The Elastic Wave animation and typography are **NOT VERIFIED** visually: the
specification assigns visual evaluation to the owner, and automated browser QA
was explicitly out of scope.

Classifications: **VERIFIED** (source-level), **NOT VERIFIED** (owner-side
visual/animation confirmation).

## 1. Root cause of paragraph-only responses

Two independent causes stacked:

1. **Prompt-level suppression (primary).** `src/lib/ai/system-prompt.ts`
   instructed models to use `###` as the only header level, to never use
   horizontal rules, and to use "top-level single-tier bullet points only
   (avoid deeply nested lists)". It had no guidance for tables and no mention
   of math, so models defaulted to flat prose even when a comparison table or
   nested outline was the right answer.
2. **CSS-level erasure (secondary).** Tailwind preflight resets heading
   `font-size` and `font-weight` to `inherit`, and `.chat-prose` in
   `src/styles/app.css` only styled `h3`. Any `#`, `##`, or `####` heading a
   model emitted rendered exactly like body text, so even structured responses
   looked like paragraphs.

Markdown parsing and streaming were not at fault: `react-markdown` + `remark-gfm`
already produced semantic tables, lists, and task items, and `MessageList`,
`ModelColumn`, and `ArtifactCanvas` all share the same renderer.

## 2. Root cause of the rigid loading animation

`src/components/chat/TypingDots.tsx` used Tailwind's `animate-bounce` on three
6px spans with negative `animationDelay` values and per-dot opacity
(`1`, `0.75`, `0.5`). Three problems:

- `animate-bounce` translates by 25% of the element height; on a 6px dot that
  is ~1.5px of travel, which reads as stationary.
- All three dots shared one keyframe with no scale deformation, so the motion
  was a mechanical vertical hop rather than a coordinated wave.
- The staggered negative delays plus decreasing opacity made the row look like
  a fading opacity animation instead of travel.

## 3. Selected Markdown rendering approach

**Improved the existing `react-markdown` 10.1.0 pipeline; Streamdown was not
adopted.**

Streamdown (`/vercel/streamdown`, checked through Context7 docs) is a
`react-markdown` replacement that requires its own plugin packages:
`@streamdown/math` (KaTeX), `@streamdown/code` (Shiki), `@streamdown/mermaid`,
`@streamdown/cjk`, plus `remend` for auto-closing incomplete syntax. It ships
its own security stack (`rehype-harden`, optional `rehype-raw`) and its own
Tailwind-based visual defaults.

Why the existing renderer won:

- It already covers every required feature except math: GFM tables, task
  lists, nested lists, blockquotes, strikethrough, links, and
  `rehype-highlight` syntax highlighting with the app's light/dark token map.
- It owns custom components this project depends on: `CodeBlock` with the copy
  button, `MermaidBlock` for PRD diagrams, and the interactive checklist `li`
  with `taskOverrides`/`onToggleTask` state. Streamdown would replace those.
- Adopting Streamdown means a second highlighter (Shiki) and its own styling
  layer, duplicating both the parser stack and the Notion design tokens.
- `rehype-sanitize` remains the single sanitization boundary.

The renderer is still extended for math only: `remark-math` + `rehype-katex`
are added to the existing plugin arrays.

## 4. Supported Markdown features

Verified by rendering (unit tests + server-render smoke check):

- Paragraphs, `#`-`####` headings with a restrained hierarchy.
- Bold, italic, strikethrough, inline code, links.
- Ordered, unordered, and nested lists; loose lists with paragraphs.
- GFM task lists (interactive checkboxes with persisted overrides).
- GFM tables with alignment attributes, hairline separators, horizontal
  scroll on narrow columns.
- Blockquotes, horizontal rules.
- Fenced code blocks with language label, syntax highlighting, copy button,
  preserved whitespace, horizontal scroll; inline code styling.
- Inline and block math through KaTeX, including ` ```math ` fences and math
  inside table cells.
- Mermaid diagrams (pre-existing, unchanged).

## 5. Final Elastic Wave implementation

`src/components/chat/TypingDots.tsx` is now three empty spans inside
`.elastic-dots`; all motion lives in `src/styles/app.css`:

- Three 7px dots, 5px gap, `min-height: 24px`.
- `animation: elastic-wave 1.45s cubic-bezier(0.45, 0, 0.25, 1) infinite`
  with delays `0`, `140ms`, `280ms`.
- Keyframes: rest at `0%/70%/100%`, ascent `translateY(-9px) scale(0.88, 1.12)`
  at `25%`, landing `translateY(2px) scale(1.2, 0.8)` at `48%`.
- `background: currentColor` with the existing `text-ink` token, so light and
  dark mode both work; no glow, gradient, opacity, or extra spinner.
- `prefers-reduced-motion: reduce` sets `animation: none`, on top of the
  global reduced-motion rule.
- No animation dependency added; native CSS transforms only.

`data-testid="typing-dots"`, `role="status"`, and `aria-label="Sedang menulis"`
are preserved.

## 6. Loading and streaming lifecycle

- `ModelColumn` computes `isWaiting` as `status === 'streaming' | 'queued'`
  **and** trimmed content empty. `MessageList` computes it as
  `message.streaming` and trimmed content empty.
- Because the condition is derived from rendered content, `generation-start`,
  `reasoning-delta`, `source`, `usage`, and empty `text-delta` events never
  remove the indicator; the first non-whitespace text does.
- Reasoning-only models keep the indicator while only reasoning tokens exist,
  which matches "no renderable answer content yet".
- One indicator per model: `ModelColumn` renders one `TypingDots` per
  generation, and `ChecklistAwareContent` returns either the checklist
  indicator or the markdown branch, never both.
- Cancel (`status: 'cancelled'`, `streaming: false`) and failure
  (`status: 'failed'`) remove the indicator immediately and keep any partial
  content.
- No fabricated progress, typing delay, or skeleton was added.

## 7. Normal chat and Compare Mode compatibility

Both surfaces use the same renderer:

- Normal chat: `MessageList` -> `ChecklistAwareContent` -> `MarkdownContent`.
- Compare Mode: `CompareGrid` -> `ModelColumn` -> same chain.
- Each generation keeps its own status and content, so one model completing
  does not stop another model's indicator; `handleStopPerModel` only changes
  the targeted generation.
- Tables and code blocks scroll horizontally inside narrow comparison columns
  (`.chat-table-wrap`, `.chat-code-pre` with `overflow-x: auto`, card content
  is `min-w-0`).
- Model identity, logo, copy, rating, retry, and stop controls are unchanged.

## 8. Existing conversation compatibility

- No schema change, no migration, no data rewrite.
- Stored messages are plain Markdown strings; the same `content` fields are
  passed to the same renderer.
- Plain-text messages still render as paragraphs; existing Markdown renders
  with the improved typography.
- Copy uses `generation.content`/`message.content` (or checklist copy text),
  so formatting is not injected into copied text.
- Regenerate, feedback/rating, and credit/entitlement paths are untouched.

## 9. Security and performance considerations

Security:

- Pipeline order is `rehypeSanitize` -> `rehypeKatex` -> `rehypeHighlight`.
  Sanitize runs on all model-authored Markdown/HTML first, so raw HTML,
  `<script>`, `<iframe>`, inline handlers, and unsafe URL schemes are removed
  exactly as before.
- KaTeX runs after sanitize because its output is deterministic markup from
  escaped TeX that includes MathML **and inline SVG** (stretchy arrows,
  radicals) plus inline `style` metrics. Whitelisting MathML, SVG, and inline
  styles inside `rehype-sanitize` would widen the boundary the spec asks to
  keep closed.
- KaTeX is configured with `trust: false`, `strict: 'ignore'`, `maxSize: 20`,
  and `maxExpand: 1000`. `\href`, `\url`, `\htmlClass`, and `\htmlStyle`
  render as inert error text; no anchors, classes, or styles are injected from
  TeX. `maxSize` clamps oversized `\rule` input.
- No `rehype-raw`, no HTML preview, no code execution, no CSP change.

Performance:

- Added client cost: KaTeX chunk `258,693 B` raw / `76,545 B` gzip; CSS bundle
  (Tailwind + KaTeX) `107,808 B` raw / `22,618 B` gzip. KaTeX emits 19 woff2
  files (`251 KB` total) that browsers fetch only for glyphs actually used.
- This matches the existing architecture: `mermaid` (~2.5 MB raw) is already
  statically bundled on the same route, so math was not lazy-loaded. A lazy
  import would render raw TeX for one frame on the first math message, which
  conflicts with the no-flicker requirement.
- Component identity is now stable: the `components` map is module-level and
  per-message state flows through a context provider. Previously a new `li`
  function was created on every streamed token, remounting every list item
  (focus loss and DOM churn). A regression test asserts the first `<li>` DOM
  node survives a streamed update.
- `MarkdownContent` stays `memo`; rendering remains browser-side; no extra
  server requests or infrastructure.

## 10. Added or removed dependencies

Added:

- `remark-math@6.0.0` - TeX delimiters in mdast.
- `rehype-katex@7.0.1` - KaTeX hast transform.
- `katex@0.16.47` - pinned to `rehype-katex`'s `^0.16.0` range so the JS
  renderer and the imported `katex/dist/katex.min.css` stay on one version.

Removed: none. (`rehype-stringify` was installed temporarily for pipeline
probing and removed before commit.)

## 11. Modified files

Commit `b3b8bd8`:

- `package.json`, `bun.lock`
- `src/lib/chat/math.ts` (new)
- `src/components/chat/MarkdownContent.tsx`
- `src/components/chat/CodeBlock.tsx`
- `src/styles/app.css`
- `tests/unit/markdown.test.ts`

Commit `f9f40a9`:

- `src/components/chat/TypingDots.tsx`

Commit `d9a5d3b`:

- `src/lib/ai/system-prompt.ts`

Commit `ae4ea49`:

- `tests/unit/markdown.test.ts`
- `tests/unit/single-loading.test.tsx`

## 12. Validation results

Run on 2026-12-25 from the repository root.

```text
$ bun x tsc --noEmit
(no output, exit 0)

$ bun x biome check ./src
Checked 286 files in 361ms. No fixes applied.
Found 4 warnings.

$ bun run build
✓ built in 5.58s
✓ built in 2.61s
✓ built in 2.79s
```

The 4 Biome warnings are pre-existing `!important` declarations in the global
`prefers-reduced-motion` block; the changed files add none.

```text
$ bun x vitest run
Test Files  4 failed | 200 passed | 7 skipped (211)
     Tests  7 failed | 1532 passed | 72 skipped (1611)
  Duration  147.63s
```

Pre-existing failures, none of which import the changed modules and all of
which reproduce in isolation:

| Test | Reason |
| --- | --- |
| `tests/unit/extract.test.ts` | R2 `getObject` mock arg shape mismatch |
| `tests/unit/p3-cutover.test.ts` | model registry cutover candidates |
| `tests/unit/auth-pages.test.tsx` (2) | brand link accessible name |
| `tests/integration/payments-core.test.ts` (3) | payments disabled in local env |

`tests/integration/compare.test.ts` and
`tests/integration/admin-pagination-db.test.ts` failed in one full-suite run
and passed in the next (load/timeout flakiness), and pass in isolation.

Focused suites for the changed renderer:

```text
$ bun x vitest run tests/unit/markdown.test.ts tests/unit/markdown-sanitize.test.tsx \
    tests/unit/syntax-highlight.test.tsx tests/unit/interactive-checklist.test.tsx \
    tests/unit/single-loading.test.tsx tests/unit/compare-loading.test.tsx \
    tests/unit/system-prompt.test.ts
Test Files  7 passed (7)
     Tests  75 passed (75)
```

Server-render smoke check of one mixed document (headings, nested lists, task
list, table with math, blockquote, rule, fenced `ts`, inline and block math):
3 MathML blocks, table, `h4`, nested `ol`, 2 task checkboxes, code label `ts`,
no `<script>`.

## 13. Atomic commit hashes

| Commit | Message |
| --- | --- |
| `b3b8bd8` | `feat(chat): render math and refine markdown response typography` |
| `f9f40a9` | `feat(chat): replace typing dots with the elastic wave indicator` |
| `d9a5d3b` | `feat(ai): guide markdown formatting instead of banning structure` |
| `ae4ea49` | `test(chat): cover math rendering, currency safety, and stream stability` |
| `cfa117c` | `style(chat): keep table headers sentence case` |

This report is committed separately after the code commits above.

## 14. Remaining limitations

- **Delimiters**: only `$$` is parsed. Single-dollar inline math is
  deliberately disabled because it mangles currency (`$5 dan $10`,
  `$5-$10`). `\(...\)` and `\[...\]` are not supported; the system prompt
  instructs `$$...$$` on one line for inline math and `$$` on its own lines for
  block math.
- **Incomplete syntax**: an unclosed fence renders as a code block, but a
  table renders as pipe text until its delimiter row arrives, and partial
  bold/italic shows its markers until closed. No auto-closing layer (`remend`)
  was added.
- **Math is not lazy-loaded**: KaTeX loads with the chat route.
- **Visual confirmation pending**: animation smoothness, spacing, dark-mode
  contrast, and table/code appearance in Compare Mode require owner review.
- Mermaid rendering, artifact canvas layout, and the composer were not
  changed.

## 15. Manual verification prompts

Run each in normal chat, then repeat in Compare Mode with two models.

1. `Bandingkan PostgreSQL, MySQL, dan SQLite untuk aplikasi SaaS kecil. Sajikan dalam tabel.`
2. `Jelaskan cara kerja HTTP caching. Gunakan heading, poin bernomor, dan satu blok kode TypeScript.`
3. `Tulis struktur deployment: environment, langkah build, langkah rollback. Gunakan nested list.`
4. `Jelaskan hukum Newton kedua dan turunkan F = m a dengan notasi matematika.`
5. `Turunkan rumus luas lingkaran dan tuliskan langkahnya sebagai persamaan blok.`
6. `Harga $5 dan $10 itu murah. Ringkas dalam satu paragraf.` (must not become math)
7. `Tulis 3 paragraf singkat tentang kopi.` (must stay plain prose)
8. Streaming: send prompt 2 and watch the Elastic Wave disappear on the first
   text token, then confirm no raw Markdown flashes and no list remount.
9. Cancel: send prompt 4, press stop mid-stream, confirm the animation stops
   and partial content remains.
10. Compare: start three models, confirm three independent indicators, stop
    one, confirm the others keep streaming.
11. Refresh the page after a formatted answer and confirm tables, code, and
    math survive history hydration.
12. Toggle dark mode and re-check math, inline code, tables, and links.

## 16. G2 integration points

- **Text part renderer**: `MarkdownContent` (`text`, `className`,
  `taskOverrides`, `onToggleTask`) is the single Markdown entry point. A G2
  part dispatcher should call it for `text` parts and sibling components for
  other parts.
- **Extension exports**: `CHAT_MARKDOWN_REMARK_PLUGINS`,
  `CHAT_MARKDOWN_PLUGINS`, and `CHAT_MARKDOWN_COMPONENTS` in
  `src/components/chat/MarkdownContent.tsx`; `MarkdownComponentOptions` for
  per-part task state. Component identities are module-level and state flows
  through `TaskContext`, so adding part-level state should follow that pattern.
- **Render sites to extend**: `ModelColumn`'s `renderMarkdown` callback and
  `ChecklistAwareContent` wrapper, `MessageList`'s assistant content block, and
  `ArtifactCanvas`'s markdown preview.
- **Stream contract**: `StreamEvent` in `src/lib/ai/multiplex.ts` (parsed by
  `parseStreamEvent` / `parseStreamEventLine`) is the typed boundary. The
  client handlers in `src/routes/chat/$conversationId.tsx` (`text-delta`,
  `reasoning-delta`, `source`, `usage`, `generation-finish`) are where an
  ordered parts array would be assembled; a new event type plus a part
  dispatcher would render markdown and component parts in order without
  touching the Markdown implementation.
- **Loading indicator**: `TypingDots` and the content-derived `isWaiting` rule
  are reusable for any part that is still waiting; no second indicator should
  be added per generation.
- **Persistence**: `messages.content` / `generationRuns.content` stay text in
  G1. G2 mixed parts need a new persisted representation; the renderer does not
  need to change for that.

## Final decision

**PASS** for source-level implementation: typecheck, lint, production build,
and all affected tests pass; math, tables, code, task lists, and the stable
streaming path are verified by unit tests and a server-render smoke check.

**Owner-side visual verification is still required** for animation feel,
typography, and light/dark appearance; this report does not claim the Elastic
Wave looks correct in a browser. G2 was not started.
