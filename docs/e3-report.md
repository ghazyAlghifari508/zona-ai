# E3 - Web Search Experience, Real-Time Research Activity & Rich Citations

**Date**: 2026-12-28
**Base commit**: `11c3d51`
**Decision**: **COMPLETE** — real-time typed web search lifecycle streamed over the existing SSE transport with Tavily abort support, adaptive gating for trivial prompts, normalized/deduplicated source metadata, safe website favicons with caching and globe fallback, interactive inline citations inside the existing `react-markdown` pipeline, compact source previews with accessible complete source list dialog, shared Compare Mode activity presentation, and zero database migrations or added dependencies.

## 1. Phase status

E3 is **COMPLETE**. All core requirements in `docs/prompts/p3.md` are implemented and verified via TypeScript (`tsc --noEmit`), Biome lint/format (`biome check ./src`), production build (`bun run build`), affected unit & PostgreSQL integration suites, Markdown/Generative UI regression suites, SSR inline citation checks, and read-only live Tavily + S2 favicon probes. Live browser visual/interactive QA (desktop, tablet, mobile, dark mode, Compare Mode column overflow) and production deployment verification are intentionally deferred to Phase E5 per Section 24. No deployment was performed.

## 2. Existing web search architecture findings

Verified directly from source before implementation:

- **Provider**: `src/lib/tavily/client.ts` (`TavilyProvider implements SearchProvider`) executes a single `POST https://api.tavily.com/search` request with `include_answer: false`, `max_results: TAVILY_MAX_RESULTS` (default `5`), and `AbortSignal.timeout(TAVILY_TIMEOUT_MS)` (default `10000` ms).
- **Composer toggle**: `src/components/chat/Composer.tsx` manages local `enableWebSearch` boolean state (default `false`) passed through `onSend` / `onSendCompare`, `savePendingMessage` (`src/lib/chat/guest-draft.ts`), and `chatSchema` / `compareSchema` (`src/lib/utils/validation.ts`).
- **Orchestration**: `sendMessageWithinCapacity` and `sendCompareWithinCapacity` (`src/server/core/chat.ts`) execute Tavily once per prompt (shared across all compared models in Compare Mode), persist rows to `web_sources` (`generation_run_id`, `conversation_id`, `url`, `title`, `snippet`, `score`, `position`), and inject `Web context (cite as [1], [2])` into the system prompt (`src/lib/ai/system-prompt.ts`).
- **Streaming**: Single-model mode branches on `generativeUiStrategy === 'native-tools'` (`createGenerativeUiSseStream`) vs standard `toUIMessageStreamResponse` / `toTextStreamResponse`. Compare Mode multiplexes `StreamEvent` objects (`src/lib/ai/multiplex.ts`).
- **Hydration & Persistence**: `getMessagesCore` (`src/server/core/messages.ts`) fetches `web_sources` ordered by `position`; `hydrateMessages` (`src/lib/utils/conversation-hydration.ts`) attaches `webSources` onto single messages and each `compareGenerations` entry.
- **Previous rendering**: `CitationDrawer.tsx` defaulted to `useState(true)` (always open), displayed raw URLs without favicons or domain names, and did not render inline interactive citations in assistant Markdown prose (`[1]` appeared as plain text).
- **Loading animation**: `TypingDots.tsx` renders the A2 Elastic Wave three-dot CSS animation (`.elastic-dots` in `src/styles/app.css`) whenever streaming content is empty.

No parallel web search pipeline was introduced.

## 3. Root cause of the previous generic loading behavior

Three coupled issues caused web search to show the ordinary `TypingDots` animation:

1. **Blocking before response headers**: Both `sendMessageWithinCapacity` and `sendCompareWithinCapacity` executed `await searchProvider.search(...)` synchronously *before* returning the streaming HTTP `Response`. While Tavily ran, the browser received zero HTTP headers and zero SSE bytes, so `MessageList` and `ModelColumn` stayed in generic `isWaiting` state (`TypingDots`).
2. **No search lifecycle events**: Neither single-model nor Compare Mode emitted any search lifecycle or `source` SSE events even after Tavily finished; `webSources` only appeared after `refreshMessages()` ran at stream completion.
3. **No caller abort wiring**: `TavilyProvider.search` accepted no `AbortSignal`, so cancelling mid-search did not abort the in-flight Tavily HTTP request.

## 4. Knowns UI reference investigation

Studied both the documentation and publicly available source registry:

- `https://knowns-ui.com/docs/ai-answer` (free registry item) — fetched full docs and extracted public registry source (`https://knowns-ui.com/r/ai-answer.json`: `ai-answer.tsx`, `ai-answer-utils.ts`).
- `https://knowns-ui.com/docs/grounded-answer` (Pro-licensed preview; documented API & interaction model reviewed).

**Decision**: Implement lightweight ZonaLLM-native equivalents using existing dependencies (React 19, Tailwind CSS v4, Radix `Popover` & `Dialog`, Hugeicons, `react-markdown`) rather than importing Knowns UI. Importing Knowns UI would introduce its entire `lib/knowns/*` utility tree, `kn-*` CSS animation suite, and a minimal custom Markdown parser (`p`, `ul`, `**bold**`, `` `code` ``, `[1]`) incompatible with ZonaLLM's GFM tables, KaTeX math, Mermaid diagrams, code highlighting, task lists, Generative UI, and custom SVG visualizations.

## 5. Adopted and rejected design patterns

**Adopted (adapted to `DESIGN.md` warm flat tokens)**:
- Compact collapsible search activity header above the answer (restrained flat style matching `ReasoningSection.tsx`).
- Interactive inline citation chips (`[favicon · n]`) opening an accessible preview popover on hover, focus, click/tap, and closing on `Escape` (implemented with existing Radix `Popover`).
- Compact source preview strip (up to 3 in single mode, 2 in Compare Mode) folding remaining entries into `+N sumber lainnya` opening an accessible Radix `Dialog`.
- Suppressing invalid/unbacked citation previews and trimming incomplete trailing partial citations (e.g. `[1`, `[1, `) while streaming.

**Rejected**:
- Card-wrapped assistant answers with shadows and repeated user question headings.
- Coding-agent step timelines with vertical rails/dots and permanent research panels.
- Artificial word-by-word reveal timer (`requestAnimationFrame` at 42 words/sec).
- Skeleton line placeholders, generic progress bars, percentages, or countdowns.
- Duplicate Copy/Regenerate/Feedback action rows and "Ask next" follow-up suggestions.
- Sparkle/robot icons and glassmorphic `backdrop-blur-md` tooltips.
- Custom Markdown parser replacing `react-markdown` or `kn-*` global CSS keyframes.

## 6. Actual provider lifecycle capabilities

Live read-only Tavily verification confirmed exact provider behavior:

- `TavilyProvider.search('dokumentasi resmi TanStack Start Next.js', { searchDepth: 'basic', maxResults: 5 })` completed in `1431 ms`, returning 5 results.
- Observed raw result keys: `["url", "title", "content", "score"]` — no `favicon` and no `published_date` were returned on basic search, and Tavily does not stream individual website visits or page fetches.
- Accordingly, truthful observable lifecycle states are: `started` (`Mencari informasi di web`), `completed` (`Menemukan N sumber`), `generating` (`Menyusun jawaban`, once inference begins with sources), terminal `completed` (`Menelusuri N sumber`), `empty` (`Tidak ada sumber web ditemukan`), `failed` (safe Indonesian timeout/unavailable message), and `cancelled` (`Pencarian web dibatalkan`). No simulated "reading each page" steps or fabricated visit logs are emitted.

## 7. Search-specific animation implementation

- Added `.search-activity-icon` and `@keyframes search-scan` in `src/styles/app.css`: a subtle elliptical drift on `Search01Icon` active strictly while `state.phase === 'searching'`.
- Respects `@media (prefers-reduced-motion: reduce)` (`animation: none`).
- Ordinary non-search chat (and skipped adaptive searches) preserve the A2 Elastic Wave (`TypingDots`) untouched.
- While search is active (`searching`, `found`, `generating` before text arrives), `TypingDots` is suppressed so multiple loading indicators never appear simultaneously.

## 8. Real-time activity event architecture

Created `src/lib/search/lifecycle.ts` with Zod-validated discriminated union `webSearchStatusEventSchema` (`type: 'search-status'`):

- Phases on wire: `started` (carries actual `query` & `scope`), `completed` (carries `resultCount` & normalized `sources`), `empty`, `failed` (`reason: 'timeout' | 'unavailable'` + safe Indonesian `message`), and `cancelled`.
- `scope`: `'single'` in single-model chat and `'shared'` in Compare Mode (truthfully representing the single shared Tavily call).
- Integrated into `StreamEvent` union and strict Zod validation inside `parseStreamEvent()` (`src/lib/ai/multiplex.ts`). Invalid `search-status` payloads (including unsafe URLs or invalid phases) throw and are rejected.
- `applySearchEvent()` and `transitionSearchPhase()` provide pure, deterministic state transitions; `formatSearchStatusLabel()` emits honest Indonesian labels.
- Live `searchState` / `sharedSearchState` (including executed `query` and `failed`/`empty`/`cancelled` states) are preserved across `refreshMessages()` inside the active session by `reconcileConversationMessages()` (`src/lib/chat/conversation-messages.ts`), matched strictly by `generationRunId`.

## 9. Source metadata normalization

Created `src/lib/search/sources.ts` shared safely across client and server:

- `safeWebUrl()` enforces `http:` / `https:` and rejects unsafe schemes (`javascript:`, `data:`, `vbscript:`, `file:`) and malformed URLs (max 2048 chars).
- `isPublicHostname()` blocks `localhost`, `0.0.0.0`, `::1`, private suffixes (`.local`, `.internal`, `.localhost`, `.lan`), RFC 1918 / loopback / link-local IPv4, and IPv6 loopback/ULA (`fc`/`fd`/`fe80`).
- `canonicalSourceKey()` deduplicates equivalent URLs (lowercased hostname without `www.`, trailing slash removed from pathname, query string preserved).
- `normalizeWebSources()` filters invalid entries, deduplicates, bounds `title` (300 chars), `snippet` (500 chars), and count (default max 20), attaches stable `id`, `domain`, `siteName` (cleaned domain, never fabricated), optional safe `faviconUrl`, and optional `publishedDate`. Supports `preservePositions: true` for persisted historical conversations so saved citation numbering never shifts.
- `buildSourceCitationMap()` builds a 1-based `Map<number, NormalizedWebSource>` matching `[position + 1]`.

## 10. Favicon implementation and caching strategy

Created `src/components/chat/SourceFavicon.tsx`:

- `getFaviconCandidates()` returns ordered safe HTTPS-only candidates: (1) provider-supplied `faviconUrl` only when `safeHttpsPublicUrl()` passes, then (2) `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32` only when `isPublicHostname(domain)` passes.
- Fixed square container (`width: size`, `height: size`, `shrink-0`) prevents layout shift (CLS).
- Uses `referrerPolicy="no-referrer"`, `loading="lazy"`, `decoding="async"`, and preserves original website colors in both light and dark themes.
- Module-level `faviconStatusCache` (`Map<string, 'ok' | 'failed'>`) avoids repeated failed requests across citations, source previews, and the complete source dialog.
- Falls back cleanly to a restrained `Globe02Icon` when unavailable or broken — no broken-image placeholders and no backend favicon scraping service (zero SSRF surface).
- Verified live HTTP 200 `image/png` responses from Google S2 for `tanstack.com`, `nextjs.org`, `react.dev`, `vuejs.org`, and `svelte.dev`.
- Existing CSP (`img-src 'self' data: blob: https:`) was not weakened.

## 11. Inline citation redesign

Created `src/lib/search/citations.ts` and `src/components/chat/InlineCitation.tsx`:

- `createCitationRehypePlugin()` runs inside the existing `ReactMarkdown` pipeline **after** `rehypeSanitize`, `rehypeKatex`, and `rehypeHighlight`, replacing valid `[1]`, `[1, 2]` text nodes with `<zona-citation data-cite-index="...">` while skipping `code`, `pre`, `a`, `script`, `style`, `svg`, `math`, `.katex`, and `.chat-code-block`.
- Mapped cleanly in `MarkdownContent.tsx` to `<InlineCitationChip />`, displaying a compact secondary chip (`[favicon · n]`) with Radix `Popover` preview showing favicon, domain, citation index, page title, snippet (when available), publication date (when available), and safe `Buka sumber` link (`target="_blank" rel="noopener noreferrer"`).
- Works with desktop hover (140 ms open / 120 ms close intent timers), keyboard focus, click/tap on touch devices, and `Escape` close.
- Invalid/unbacked citation numbers (e.g. `[99]`) never render a fabricated preview or dead link; they remain inert plain text.
- `trimTrailingPartialCitation()` hides incomplete trailing citation tokens (e.g. `[1`, `[1, `) only while streaming with active search/sources.

## 12. Source preview implementation

Created `src/components/chat/SourcePreviews.tsx` (replacing `CitationDrawer.tsx`):

- Renders a single compact `Sumber` section below response content (never duplicated above and below).
- Shows up to 3 representative items in single mode (`grid-cols-1 sm:grid-cols-3`) and up to 2 items in Compare Mode (`compact={true}`, `grid-cols-1 min-[420px]:grid-cols-2`).
- Each item is a flat hairline link showing favicon, truncated domain, citation index, and single-line clamped title — no thumbnails, promotional copy, or nested card wrappers.
- Renders nothing when no valid sources exist.

## 13. Complete source list implementation

Inside `SourcePreviews.tsx`:

- When `sources.length > maxVisible`, displays stacked mini favicons alongside exact count `+{extraCount} sumber lainnya`.
- Opens an accessible Radix `Dialog` (`w-[calc(100vw-2rem)] max-w-lg max-h-[80vh] overflow-y-auto`) titled `Semua sumber ({normalized.length})`.
- Uses a flat `divide-y divide-hairline` list showing favicon, domain, `[position + 1]`, optional `publishedDate`, title, clamped snippet, and safe external link icon.
- Inherits Radix keyboard navigation, focus trapping, `Escape`-to-close, and focus restoration without altering Compare Mode column heights or sibling layout.

## 14. Streaming integration

Updated `src/server/core/chat.ts` (shared `executeNormalizedWebSearch` helper):

- When `shouldExecuteWebSearch()` is `true`, both `sendMessageWithinCapacity` and `sendCompareWithinCapacity` now return SSE `Response` headers immediately with `startSseKeepalive` (`: open\n\n` + `: ping\n\n`) and register `AbortController`s in `controllers` before running Tavily.
- Emits real `search-status` events (`started` -> `completed` / `empty` / `failed` / `cancelled`) inline over the same SSE transport, persists normalized `web_sources` before emitting `completed`, then immediately invokes `streamText()` with zero artificial buffering or delays.
- When `shouldExecuteWebSearch()` is `false`, existing non-search streaming paths execute untouched with zero overhead.
- Updated `src/routes/chat/$conversationId.tsx` (`handleSend`, `handleSendCompare`, `handleStop`) to apply `search-status` events in real time, advance `found` -> `generating` on first token/tool/generation-start, finalize `completed` on stream end, and transition active search states to `cancelled` on stop.

## 15. Adaptive search behavior

Created `src/lib/search/adaptive.ts` (`shouldExecuteWebSearch`):

- Distinguishes between toggle enabled vs search actually executed vs results returned vs results used.
- When `enableWebSearch` is `false`, returns `false`.
- When `enableWebSearch` is `true`, skips only trivial greetings/acknowledgements (`Halo, apa kabar?`, `Terima kasih`, `Selamat pagi`) and pure simple arithmetic (`2 + 2 berapa?`, `hitung 100 / 4`), while preserving explicit search requests (`cari`, `search`, `riset`, `dokumentasi`, `terbaru`, `berita`, `web`, URLs, etc.) and substantive queries.
- Frontend never displays research activity merely because the web toggle is enabled; it transitions away from `TypingDots` strictly upon receiving a server-emitted `search-status` event.

## 16. Compare Mode integration

Updated `src/components/chat/CompareGrid.tsx` and `src/components/chat/ModelColumn.tsx`:

- Compare Mode shares one Tavily request per prompt (`fetchCount === 1`, verified by `tests/integration/search.test.ts`), emitting a single shared `search-status` event (`scope: 'shared'`).
- Renders one compact `<SearchActivity state={sharedSearchState} compact={true} />` above the grid instead of falsely implying independent searches per model.
- Suppresses `TypingDots` inside all columns while shared search is `searching` or `found`; once inference begins, each column shows its own independent streaming/loading/error/cancelled state.
- On reload of a persisted compare turn, `CompareGrid` derives one shared collapsed `Menelusuri N sumber` bar when all non-empty column source sets match (otherwise each column renders independently).
- `ModelColumn` passes `compact={true}` to `SourcePreviews` (max 2 visible previews + dialog), keeping narrow columns clean and independent without shifting sibling heights.

## 17. Rich Markdown compatibility

- Inline citations run as a post-sanitize rehype plugin inside the existing `ReactMarkdown` pipeline — no second Markdown parser.
- Verified compatibility across headings, paragraphs, lists, GFM tables (inline citations inside `<td>`), inline code (`arr[1]` untouched), fenced code blocks, links (`link [1]` untouched), KaTeX math, Mermaid blocks, task lists, and safe images (`markdown.test.ts` 19/19, `markdown-sanitize.test.tsx` 4/4, `markdown-images.test.tsx` 7/7, SSR table check passed).

## 18. Generative UI compatibility

- Single-model `native-tools` branch pipes `createGenerativeUiSseStream(result.fullStream, { heartbeatMs: 0 })` straight through the same SSE stream right after `search-status` events, preserving `ui-spec`, `ui-fallback`, `visual-spec`, and `visual-fallback` ordering.
- `generative-ui.test.tsx` (37/37), `generative-ui-g3.test.tsx` (41/41), `generative-ui-g4.test.tsx` (41/41), and `generative-ui-g5.test.tsx` (13/13) all pass.

## 19. Conversation history and persistence

- Persisted `web_sources` rows use existing columns only — zero database migrations.
- `hydrateMessages()` (`src/lib/utils/conversation-hydration.ts`) normalizes legacy and new persisted rows via `normalizeWebSources(rows, { preservePositions: true })`, reconstructing `id`, `domain`, `siteName`, and safe favicon candidates deterministically from saved URLs without triggering new searches or inference.
- Completed historical single/compare responses render collapsed `Menelusuri N sumber` (expandable to inspect saved sources; `query` omitted honestly when not stored) alongside interactive inline citations and `SourcePreviews`.

## 20. Error and cancellation handling

- `TavilyProvider.search` combines caller `signal` with `AbortSignal.timeout(TAVILY_TIMEOUT_MS)` via `AbortSignal.any`.
- `stopGenerationCore` / SSE `cancel()` aborts the in-flight Tavily fetch (in Compare Mode, aborts shared search when all columns abort or the SSE stream cancels), calls `failChatGeneration`, refunds credits, emits `search-status: cancelled`, and closes cleanly.
- Timeout vs unavailable failures emit safe Indonesian messages (`Pencarian web melebihi batas waktu...` / `Pencarian web tidak tersedia...`) — never raw JS errors, stack traces, or credentials.
- Model generation still continues gracefully without fabricated citations when search fails or returns empty results.
- Legacy `X-Web-Search-Status: unavailable` toast fires only if no `search-status` SSE event was received, preventing duplicate alerts.

## 21. Security and privacy verification

- Static scan across all new E3 modules and `src/lib/tavily/client.ts`: zero `as any`, `as never`, `@ts-ignore`, `@ts-expect-error`, or exposed credentials.
- Verified programmatically: `safeWebUrl` rejects `javascript:` and `data:`; `isPublicHostname` rejects `localhost`, `127.0.0.1`, `169.254.169.254`, `10.0.0.1`, `192.168.1.5`, and `::1`; `safeHttpsPublicUrl` rejects plain `http:` and loopback favicons; `getFaviconCandidates` returns `[]` for private hosts; `parseWebSearchStatusEvent` and `parseStreamEvent` reject malformed events and `javascript:` URLs.
- All external links use `target="_blank" rel="noopener noreferrer"`; all favicon `<img>` tags use `referrerPolicy="no-referrer"`.
- Existing `rehypeSanitize`, CSP (`src/lib/security/response.ts`), auth, entitlement, conversation limits, and credit accounting remain untouched.

## 22. Performance and resource considerations

- Zero added dependencies, zero Redis/workers/Chromium/VPS/favicon proxy services.
- CSS-only scan animation with `prefers-reduced-motion` support.
- Single Tavily request shared across Compare Mode columns; bounded metadata payload (`maxSources: 20`, `title <= 300`, `snippet <= 500`, `query <= 500`, `date <= 64`).
- Module-level browser favicon status cache prevents redundant failed image requests.
- Non-search requests bypass the search SSE wrapper entirely.

## 23. Responsive design considerations

- Single mode `SourcePreviews` uses `grid-cols-1 sm:grid-cols-3` (up to 3 items).
- Compare Mode `SourcePreviews` uses `compact={true}` (`grid-cols-1 min-[420px]:grid-cols-2`, up to 2 items).
- Complete source list `Dialog` uses `w-[calc(100vw-2rem)] max-w-lg max-h-[80vh] overflow-y-auto`.
- Inline citation preview `Popover` uses `w-[min(18rem,calc(100vw-2rem))]` with tap support.
- Search activity domain chips wrap cleanly (`flex-wrap`) with truncated domains (`max-w-[180px] truncate`).
- Note: visual layout checks across real desktop/tablet/mobile viewports are deferred to Phase E5 (no automated browser QA in E3).

## 24. Actual acceptance scenario results

| Scenario | Verification method | Result |
| --- | --- | --- |
| A — Ordinary conversation (`Halo, apa kabar?`) | `shouldExecuteWebSearch('Halo, apa kabar?', true) === false`; `single-loading.test.tsx` (10/10) | PASS (unit/logic; browser deferred to E5) |
| B — Explicit web search (TanStack Start & Next.js) | Real Tavily probe (`1431 ms`, 5 real results normalized), real S2 favicon HTTP 200 PNG checks, `integration/search.test.ts`, SSR citation check | PASS (provider + pipeline; live UI deferred to E5) |
| C — Multiple sources (React, Vue, Svelte) | Real Tavily probe (6 real results normalized), `citation.test.ts` (5/5: preview cap, `+N sumber lainnya`, Dialog Escape close) | PASS (provider + component; live UI deferred to E5) |
| D — Rich sourced response (table + citations) | SSR table inline citation output (`<td>TanStack</td><td><button data-cite="1">1</button></td>`), `markdown.test.ts` (19/19) | PASS (SSR + unit; live UI deferred to E5) |
| E — Search and visualization | `generative-ui*.test.tsx` (132/132), `native-tools` SSE passthrough preserving `ui-spec` / `visual-spec` ordering | PASS (regression + code path; live UI deferred to E5) |
| F — Compare Mode (shared search, no leakage) | `integration/search.test.ts` (`fetchCount === 1`, 4 identical rows across 2 models), `integration/compare.test.ts` (16/16), `compare-loading.test.tsx` (13/13), `compare-card-layout.test.tsx` (13/13), `compare-streaming-guard.test.tsx` (8/8) | PASS (integration + unit; live UI deferred to E5) |
| G — Conversation history reopen | `conversation-hydration.test.ts` (12/12), `preservePositions: true` normalization, no re-search on hydration | PASS (unit/logic; live UI deferred to E5) |
| H — Cancellation & errors | `tavily.test.ts` (4/4), `integration/search.test.ts` (Tavily fail -> 0 sources, still streams), abort wiring in `chat.ts` & `handleStop`, security/invalid-event checks, `SourceFavicon` error fallback | PASS (integration + unit + static; live UI deferred to E5) |
| I — Mobile and tablet responsive layouts | Tailwind responsive classes verified in source & `citation.test.ts` compact mode | NOT BROWSER-VERIFIED (deferred to E5 per Section 24) |

Live Tavily and Google S2 favicon checks ran against real external endpoints without writing to production data. No responses or search results were hardcoded. Live LLM end-to-end streaming in a real browser was not run during E3.

## 25. Regression findings and fixes

- **Biome Rules-of-Hooks catch**: During initial lint, `MessageItem` in `src/components/chat/MessageList.tsx` had three `useMemo` calls placed after early returns (`user` and `compareGenerations`). Fixed immediately by moving all three hooks unconditionally to the top of `MessageItem` before any early return; `biome check ./src` now passes with 0 errors across 348 files.
- **CPU contention during initial parallel test run**: Running `bun run build`, unit suites, and integration suites simultaneously caused 3 `5000 ms` test timeouts during Vite bundling. Re-running `search.test.ts`, `compare.test.ts`, and `chat.test.ts` cleanly with `--testTimeout=15000` passed 39/39.

## 26. Modified files

```
A  src/lib/search/adaptive.ts
A  src/lib/search/citations.ts
A  src/lib/search/lifecycle.ts
A  src/lib/search/sources.ts
M  src/lib/tavily/client.ts
M  src/lib/ai/multiplex.ts
M  src/lib/utils/conversation-hydration.ts
M  src/server/core/chat.ts
M  src/styles/app.css
A  src/components/chat/SourceFavicon.tsx
A  src/components/chat/SearchActivity.tsx
A  src/components/chat/InlineCitation.tsx
A  src/components/chat/SourcePreviews.tsx
D  src/components/chat/CitationDrawer.tsx
M  src/components/chat/MarkdownContent.tsx
M  src/components/chat/MessageList.tsx
M  src/components/chat/CompareGrid.tsx
M  src/components/chat/ModelColumn.tsx
M  src/lib/chat/conversation-messages.ts
M  src/routes/chat/$conversationId.tsx
M  tests/unit/citation.test.ts
A  docs/e3-report.md
```

(Pre-existing dirty edits in `docs/prompts/p1.md`–`p6.md` were left untouched.)

## 27. Added or removed dependencies

None. Zero packages added, removed, or upgraded.

## 28. Database migrations

None. Existing `web_sources` columns store all persisted source metadata cleanly and remain backwards-compatible with older conversations.

## 29. Verification command results

| Command | Result |
| --- | --- |
| `bun x tsc --noEmit` | 0 errors |
| `bun x biome check ./src` | 348 files checked, 0 errors |
| `bun run build` | succeeded in 16.83 s (`extract-worker.js` 3.32 MB) |
| Unit tests (14 affected files: `citation`, `tavily`, `multiplex`, `system-prompt`, `conversation-hydration`, `conversation-streaming-hydration`, `single-loading`, `compare-loading`, `compare-card-layout`, `sse-hardening`, `compare-status`, `compare-streaming-guard`, `compare-terminal`, `chat-layout`) | 14 files, 124 tests passed |
| Regression unit tests (7 Markdown + Generative UI files: `markdown`, `markdown-images`, `markdown-sanitize`, `generative-ui`, `generative-ui-g3`, `generative-ui-g4`, `generative-ui-g5`) | 7 files, 162 tests passed |
| PostgreSQL integration tests (`search.test.ts`, `compare.test.ts`, `chat.test.ts`) | 3 files, 39 tests passed |
| Live Tavily + S2 favicon + security + lifecycle + AST probe | passed (`REAL_TAVILY_MS: 1431`, 5/5 S2 HTTP 200 `image/png`, all security checks clean, invalid event rejected) |
| SSR inline citation & table check | passed (valid `[1]`/`[2]` buttons rendered in `<p>` and `<td>`, `[99]` left inert, `<code>arr[1]</code>` untouched, no raw `<zona-citation>`) |
| Automated browser QA / Playwright | Not run during E3 per Section 24 (deferred to E5) |

## 30. Atomic commit hashes

```
17c164b feat(search): add source normalization, adaptive gating, lifecycle, and citation AST
587dd33 feat(search): stream real-time Tavily lifecycle events with abort support
6825e1c feat(chat): add favicons, search activity, inline citations, and source previews
```

(Followed by the `docs(e3)` commit adding this report.)

## 31. Remaining limitations and blockers

- **Visual browser verification deferred to E5**: Real browser rendering across desktop, tablet, mobile, dark mode, Compare Mode narrow columns, popover positioning, favicon visual crispness, and `prefers-reduced-motion` behavior have not been visually verified in E3.
- **No query persistence on reload without DB migration**: Historical conversations loaded from PostgreSQL display `Menelusuri N sumber` and the real saved source list, but the search query string is available only within the live session (unless persisted later via an explicit schema migration).
- **Tavily basic search metadata**: Basic Tavily responses do not include `favicon` or `published_date`; favicons rely on Google's public S2 HTTPS endpoint (`sz=32`) with client-side caching and `Globe02Icon` fallback.
- **Composer untouched**: Prompt history (Arrow Up/Down) and composer background masking were intentionally left out of scope for E4.
- **No production deployment**: No deployment or production verification was executed.

## 32. Phase E4 readiness

E3 is complete and ready for Phase E4 once approved by the owner. Real-time search activity, abortable Tavily streaming, adaptive gating, normalized source metadata, safe favicons, interactive inline citations, compact source previews, complete source list dialog, and Compare Mode shared search handling are all in place with clean typecheck, lint, build, and 325 passing targeted tests.

E3 stops here. No automatic progression to E4.
