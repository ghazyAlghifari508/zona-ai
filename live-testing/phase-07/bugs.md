# Phase 07 — Bug Log

Severity: P0 security/data-loss/unusable · P1 core failure · P2 significant UX/functional · P3 minor visual.

Status: CANDIDATE (not yet reproduced/root-caused) · OPEN · FIXED · RETESTED · WONTFIX (reason).

---

## BUG-CAND-1 — Analytics consent banner overlaps landing composer controls (possible)

- **Severity (if confirmed):** P2 (could block send control on first visit at desktop width).
- **Area:** Analytics consent notification placement vs composer anchor.
- **First observed:** 2027-01-01, local dev, viewport CSS 1536×770 (DPR 1.25), logged-in home `/` (new-chat hero composer).
- **Evidence:** `screenshots/T26-01-consent-initial.png`; read-only geometry probe:
  - banner rect `{left:1164, right:1524, top:610, bottom:758}` (360×148), bottom-right anchored.
  - composer container rect `{left:514, right:1302, top:536, bottom:668}`.
  - intersection x[1164..1302] y[610..668] → `bannerOverlapsComposer=true`.
  - no full-screen backdrop (expected).
- **Hypothesis:** `useConsentPlacement` anchors to `[data-analytics-consent-anchor]`, which is only rendered inside the chat route (`src/routes/chat/$conversationId.tsx:3841`); the index/new-chat hero composer may lack the anchor, so the banner falls back to viewport bottom-right and overlaps the centered hero composer's bottom-right controls.
- **Must verify before filing:**
  1. `elementFromPoint` at the send-button center while banner visible (does banner intercept the click?).
  2. Same geometry on an actual `/chat/:id` conversation route (anchor present) — expected no overlap.
  3. Fresh isolated context (consent unset) so state is real.
  4. Mobile/tablet geometry (T26/T27).
- **Rule:** do not "fix" by hiding the banner; determine intended placement contract from `useConsentPlacement.ts` + `AnalyticsConsentNotification.tsx` + CSS `app.css:714`.

---

## BUG-1 — PDF preview crashes the conversation tree (`loadedDoc.destroy is not a function`) — FIXED

- **Severity:** P1 (a generated PDF becomes unusable; the whole chat route collapses into `CatchBoundary` → "Percakapan gagal dimuat.").
- **Area:** `src/components/artifacts/PdfPreview.tsx`, pdfjs-dist 6.5.438.
- **Reproduced:** opened `Laporan Evaluasi Vendor` (`98deafa6…`) in `8198c39a…` after generating a second PDF; console showed
  `TypeError: loadedDoc.destroy is not a function … error occurred in the <PdfPreview> component … using the error boundary you provided, CatchBoundary`,
  and the route rendered `Percakapan gagal dimuat.` Reload reproduced it consistently.
- **Root cause:** the loading task promises a `PDFDocumentProxy`, whose public API in pdfjs-dist 6.x exposes `cleanup()` but **no `destroy()`** (verified against `node_modules/pdfjs-dist/types/src/display/api.d.ts`: `PDFDocumentLoadingTask.destroy(): Promise<void>` at line 879; `class PDFDocumentProxy` has no `destroy`). The component's local `PdfDocumentProxy` type wrongly declared `destroy(): Promise<void>`, so the type checker never caught the call. Effect cleanup and the not-active branch both called it.
- **Fix (commit `3a677881c7`):** track the `PDFDocumentLoadingTask` and call `task.destroy()` in cleanup; declare `cleanup()` on the proxy type; drop the bogus `destroy()` from it.
- **Verified after fix:** reloading the same conversation → 0 console errors; opening PDF #1 → preview "1 / 2"; opening PDF #2 (unmount path) → previews render, **0 console errors**, `CatchBoundary` no longer triggers. `bun x tsc --noEmit` → exit 0.
- **No regression test added:** the repo forbids testing UI markup/components and there is no existing component-test harness for pdfjs; coverage is the live browser verification above plus typecheck.

## BUG-2 — Native document mention-revise is routed to a pipeline that rejects it (design inconsistency) — FIXED (UI side) 2027-01-02

- **Severity:** P2 (contradictory UX; a user following the app's own mention “Revisi” action always fails; no data loss, nothing charged).
- **Area:** `src/routes/chat/$conversationId.tsx` (`handleSend` dispatch) vs `src/server/core/artifact-operations.ts:71-76`.
- **Reproduced:** in `8198c39a…`, mention **Laporan Evaluasi Vendor** (PDF, v1) → click the chip until it reads **Revisi** → send a revision instruction.
  Request `generateArtifacts` returned **HTTP 200** with body
  `{"message":"Revisi dokumen PDF/DOCX/XLSX dilakukan langsung melalui percakapan biasa."}` (`$TSR/Error`), the assistant bubble showed **“Model gagal merespons.”**, and **no `generation_runs` row was created** (no credits charged).
  Reproduced twice (models `zro-prod/zro/deepseek-v4.1-flash` and `cor-prod/deepseek-v4-1-flash-1017`).
- **Root cause:** the server deliberately guards native documents in the artifact-revision pipeline (`artifact-operations.ts` throws `ERR-003`), instructing “revise via plain chat”. But the composer still offers a **Revisi** chip mode for PDF/DOCX/XLSX and dispatches it (via `resolveArtifactDispatch`) to `handleSendArtifactRevise` → `generateArtifacts`, guaranteeing that error. Additionally, plain chat only exposes artifact mentions as `mode:"context"`, and the model context (`buildMentionContext`) includes the artifact **ID** but not the **`versionId`** that `generate_document` requires for `mode:"revise"`.
- **Observed plain-chat fallback:** sending a context mention with “make a new PDF adding X” produced a **new artifact** (`81f7e630…`, 36,692 B) rather than a new version of the original — consistent with the missing `versionId`, but it means the documented path cannot currently produce a native-document *revision*.
- **Recommended fix:** either (a) disable/convert the Revisi mode for native kinds in the chip UI and surface a clear “use chat to revise” hint, or (b) make the plain-chat mention context carry `versionId` (and instruct `generate_document mode:"revise"`), then verify a true v2. Needs a product decision + tests in the existing artifact suite.

## BUG-3 — Design follow-up without an artifact mention forks a new artifact instead of revising (context not honoured) — OPEN (product/UX decision)

- **Severity:** P2 (high user impact: work forks into duplicates; the user sees the *old* artifact and believes nothing happened; 3 extra design generations burned).
- **Area:** artifact dispatch (`src/server/core/artifact-operations.ts` → `operation` resolution) + composer default.
- **Reproduced (conversation `c29802fa…`, artifact `Arus — Admin SaaS` `e1b71b37…`):** with **no artifact mention** in the composer, sending the spec prompt
  *"Tambahkan satu halaman Settings dengan gaya visual yang sama. Pertahankan seluruh halaman yang sudah ada."* twice (once with `…flash-1017`, once with standard `…)`
  produced **three design artifacts**: `e1b71b37` (2 frames), `0fe134ff` (3 frames), `c78ae524` (3 frames). Each retry ran `operation:"create"` (server lifecycle log) and persisted a brand-new artifact.
  Nothing was appended as a v2 of `e1b71b37`. The workspace kept showing the first artifact, so from the UI the request looked like a no-op until you opened the new tabs.
- **Evidence:** `screenshots/BUG3-three-design-artifacts.png`; conversation message list shows three separate design-artifact cards (`2 frames`, `3 frames`, `3 frames`).
- **Note:** the *content* itself was correct — the new artifact contains `ringkasan`, `langganan`, `pengaturan` with the existing frames intact and no frame overlap — so this is a routing/continuity defect, not a generation defect.
- **Recommended fix:** when a design canvas is the active artifact in the conversation, default the next artifact intent to `revise` with the active artifact (or surface a "Continue this artifact / Create new" choice in the composer) instead of silently creating a sibling. Needs a product decision + dispatch tests.

## BUG-4 — Inline text editing cannot work: bridge script lost in an opaque-origin sandbox — FIXED 2027-01-02

- **Severity:** P1 (the whole inline text-editing feature — Text tool → click heading → edit → commit — is non-functional).
- **Area:** `src/lib/design/bridge-script.ts` (`DESIGN_EDIT_BRIDGE_SCRIPT`) + `src/components/artifacts/design/DesignFrame.tsx:181`.
- **Reproduced (design artifact `0fe134ff…`, current v1, Canvas mode, Text tool active, frame `ringkasan` selected):**
  the editable iframe correctly got `sandbox="allow-scripts"`, had the bridge injected (`meta[name=zona-edit-channel]`, `data-zona-edit-element="…"` attributes present, CSP hash verified equal to `sha256-C86cmljEodC58htiRdYC2wLdExaR2hmOl3pc6sKmwy0=`), yet
  - clicking a heading (`uid=230_22`, real click, "Successfully clicked") produced **no editor**, no `contenteditable`, no outline;
  - no status/error surfaced; console clean apart from the pre-selection sandbox notice.
- **Root cause:** the injected bridge starts with `const send = (type, extra = {}) => parent.postMessage({type, channel, ...extra}, '*')`.
  A frame sandboxed with **only** `allow-scripts` (no `allow-same-origin`) has an **opaque origin**, where `window.parent` access throws `SecurityError`.
  The IIFE therefore throws before `send('design-text-ready')`, so the parent never learns the bridge is ready and never receives `design-text-select` / `design-text-edit`.
  (Verified: `DesignFrame.tsx` renders `sandbox={bridge ? 'allow-scripts' : ''}` — no `allow-same-origin`; the script text is exactly 2,152 chars and does use `parent.postMessage`.)
- **Secondary contradiction in the same script:** `finish(commit)` resets `element.textContent = original` and only *then* reads `element.innerText` for the edit payload — so even if the bridge ran, commits would always send the original text (no-op edits).
- **Recommended fix (needs owner decision):** communicate without `parent`: emit to the host via `window.top` is equally opaque — instead pass a `MessageChannel` port into the frame (parent creates `new MessageChannel()`, posts `port2` in an init message and the script `port2.onmessage`/`port1.postMessage`), or serve the frame from the app origin with `allow-scripts allow-same-origin` while keeping the strict CSP. Also read `innerText` **before** restoring `original`, and add a unit test for `applyInlineText`/bridge messaging.
- **Not fixed in this phase:** a change here alters the security posture of generated HTML rendering; it needs the owner's call between the two options above.

## BUG-5 — Analytics consent notification overlaps the composer on the new-chat route — FIXED 2027-01-02

- **Severity:** P2 (covers the composer's bottom-right area including the send button on desktop; on mobile it sits over the composer block).
- **Area:** `src/components/analytics/useConsentPlacement.ts` (anchor lookup) + missing `data-analytics-consent-anchor` on the index/new-chat composer.
- **Reproduced (fresh consent state, 1536×770 desktop, `http://localhost:3000/`):** the notification renders in `viewport` mode at `x1164–1524, y610–758`.
  The composer occupies `x514–1302, y536–668` and the `send-button` intersects the banner → **`overlapsComposer: true`, `coveringControls: [send-button]`**.
  Measured again at 390×844: banner `x18–378, y684–832`, `overlapsComposer: true` (send button itself not covered).
- **Root cause:** `measureConsentPlacement()` only uses composer placement when `[data-analytics-consent-anchor]` exists; when the anchor is missing it falls back to `VIEWPORT_PLACEMENT` (fixed bottom-right). Grep confirms `data-analytics-consent-anchor` exists **only** in `src/routes/chat/$conversationId.tsx` — the index/new-chat composer has no anchor, so the banner is pinned to the viewport corner and lands on the composer.
- **Also verified good:** no blocking backdrop (`elementFromPoint(center)` is not the banner), copy is concise ("Bantu tingkatkan ZonaLLM", "Tolak", "Izinkan analytics", "Detail privasi"), dismiss available, and dismissal is not treated as consent (`analytics-consent-dismiss` only sets a session dismissal).
- **Recommended fix:** render the anchor on the index composer too (or move `VIEWPORT_PLACEMENT` above the composer's height), plus a placement unit test for the no-anchor case.

## BUG-6 — "Coba lagi" replays the original model, ignoring the user's current selection — FIXED 2027-01-02

- **Severity:** P2 (recovery is effectively impossible when the original model is the failing one: the retry reproduces the same error).
- **Area:** `src/routes/chat/$conversationId.tsx` — `resend` closure (~1549) and `handleRetry` (~3205 `single.onRetry()`).
- **Reproduced (conversation `974d8075…`, model Auto → failure):**
  1. Sent a prompt with model **Auto** → assistant bubble `ERR-001 Model gagal merespons.`, run `failed model=auto`, credit charged −3 then refunded `+3` (bal back to 668).
  2. Switched the composer selector to **DeepSeek V4.1 Flash** (verified `aria-label="Pilih model: DeepSeek V4.1 Flash"`).
  3. Clicked **"Coba lagi"**. The new `generation_runs` row was again **`model=auto`** (failed ERR-001 identical) — the switch was ignored.
- **Root cause:** `const resend = () => void handleSend(content, modelId, skillId, attachmentIds, enableWebSearch, artifactMentions)` captures the *original* `modelId` ("auto"). `handleRetry` prefers `single.onRetry()` (this-session retry) → `retry()` → `resend()`, so the retried request reuses the stale model. Switching the selector only changes state read by a fresh composer send.
- **Verified good around the failure:** loading stopped, the message was understandable (`ERR-001` + "Coba lagi"), **no duplicate assistant message** (2 messages: user + empty assistant), **no duplicate credit deduction** (−3 refunded +3), chat still usable afterwards.
- **Recommended fix:** make retry read the current selected model (pass it in, or drop `onRetry` when the selected model changed since the failure), and add a test asserting the retried request's model equals the current selection.

---

# Resolution log — 2027-01-02

## BUG-4 — FIXED (`9925e286b0`)

Approach chosen by the owner: **MessageChannel**, keeping the frame sandboxed with `allow-scripts` only (no
`allow-same-origin`, so the opaque origin and the strict CSP stay intact).

What changed:

1. `src/lib/design/bridge-script.ts` — no `parent` / `window.top` reference for messaging. The frame announces
   `design-text-request` to `window.top` (the one cross-origin-safe call) and receives a transferred `MessagePort`;
   everything after that travels on the port. `start()` returns a port-replacement hook so a re-rendered iframe
   adopts a fresh port instead of dying.
2. `src/lib/design/editing-bridge.ts` — `readPortRequest()` validates the plain request (`origin === 'null'`),
   `readBridgeMessage()` accepts the port contract (`origin === ''`, no source window) and `initBridgeMessage()`
   carries the init envelope. `textTargets` / `mark` were left on their original `startOffset` contract.
3. `src/lib/design/sha256.ts` — pure-TS SHA-256, because `node:crypto` is externalised in the client bundle and
   silently broke `DESIGN_BRIDGE_HASH` (every design page failed to load until this was fixed). `DESIGN_BRIDGE_HASH`
   is now derived from the script instead of a hand-copied constant.
4. `src/components/artifacts/design/DesignFrame.tsx` — the host answers only its own `contentWindow`, hands over a
   fresh `MessageChannel` per request, re-offers a port until the handshake completes, and allows re-handshakes.

Live verification (artifact `06795845…`, v4, Canvas, frame `beranda`, Text tool):

| Step | Result |
| --- | --- |
| Editable iframe | `sandbox="allow-scripts"`, `pointer-events: auto` (handshake completed) |
| Edit targets stamped | **39** elements with `data-zona-edit-element` |
| Click H1 | `contenteditable="plaintext-only"`, element focused, id `5693` |
| Commit (Enter) | version `v5` created, `revision_origin=manual`, `source_version_id` set |
| Content check | v5 `<h1>` = **"Secangkir dari lereng Pangalengan."** (edited text persisted in R2) |

Tests: `tests/unit/design-editing.test.ts` — 14/14 pass, including the SHA-256 equivalence check and the new
sandbox-safety assertion (requests a port, never reads `parent`).

## BUG-6 — FIXED (`a90fe36309`)

`resend` now reads the live selection through `modelIdRef` instead of the `modelId` captured at send time.

Live verification (conversation `9cfb14e7…`): sent with **Auto** → run `failed model=auto`; switched the selector to
**DeepSeek V4.1 Flash**; clicked **Coba lagi** → new run **`zro-prod/zro/deepseek-v4.1-flash` … `completed`**.
Previously this retry replayed `auto` and failed identically.

## BUG-5 — FIXED (`68f8717df3`)

`src/routes/index.tsx` — the new-chat composer container now carries `data-analytics-consent-anchor`.

Live verification (fresh consent state, 1536×770): placement switched from `viewport` to **`composer`**, banner
`x942 y381` sits **above** the composer `x514 y536` → `overlapComposer: false`, `coversSendButton: false`
(previously `overlapComposer: true`, covering `send-button`).

## BUG-2 — FIXED on the UI side (`c29df351ec`)

Chosen direction (a) from the recommendation: stop offering a mode the server rejects by design. The mention chip
no longer renders the Revise/References toggle for native documents and shows a non-interactive **"Konteks"** label
with the hint "Dokumen native direvisi lewat percakapan biasa"; design/canvas artifacts keep the toggle.

Verified by rendering both kinds: native → `Konteks`, no `Revisi`; design → `Referensi` toggle present.
Mention suites still pass (26/26).

**Still open on the product side:** the model-visible mention context carries only the artifact **id**, not
`versionId`, so the documented "revise via plain chat" path still cannot produce a native-document *v2*. Direction
(b) — passing `versionId` through chat context and instructing `generate_document mode:"revise"` — is untouched.

## BUG-3 — OPEN (deliberate product semantics, not fixed here)

A follow-up design message with **no mention** still creates a new artifact rather than revising the one on screen.
`resolveArtifactDispatch` returns `artifact-create` whenever no mention is in `revise` mode and the skill is an
artifact skill; `detectArtifactIntent` only promotes a mention to `revise`, never invents one.

Making this revise implicitly would change product semantics (an invisible artifact silently mutated by a message
the user did not target), so it needs an explicit owner decision. The safe alternative — pre-selecting the on-screen
artifact as a `revise` mention when the user continues an artifact conversation — is the recommended follow-up.
