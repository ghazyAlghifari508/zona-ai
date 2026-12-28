# E4 — Composer Refinement, Prompt History & UI Cleanup

**Date:** 2026-12-28
**Base commit:** `1d217f6`
**Status:** **COMPLETE** — composer background occlusion and measured scroll clearance are implemented; prompt history uses accepted user messages from the active conversation; the Premium hint is removed. Typecheck, source lint, production build, and 82 focused unit tests passed. Browser visual QA and deployment remain in E5.

## 1. Phase status

E4 is **COMPLETE** for implementation and source-level verification. The owner-facing composer styling and controls remain in place. Keyboard and message-history behavior have focused unit coverage. Desktop, tablet, mobile, and live theme appearance were not browser-verified because E4 excludes automated browser QA and reserves comprehensive live verification for E5.

## 2. Existing composer architecture findings

The existing `Composer` owns textarea growth, draft updates, attachments, artifact mentions, model and Compare Mode selection, web search state, and Enter-to-send behavior. The conversation route places it in one absolutely positioned bottom container shared by Single Model and Compare Mode. `MessageList` uses the route's message scroll container, while its inner content supplied static bottom padding. Narrow toolbars wrap through the existing container query, and the bottom inset already includes `env(safe-area-inset-bottom)`.

The E1 report confirms catalog-driven Premium classification and credit costs. E2 confirms persisted user-message counting and server-side limit enforcement, with one user row for a Compare Mode prompt. E3's search activity and citation rendering remain in `MessageList`; those paths were not changed.

## 3. Root cause of conversation text leakage

The composer container was absolutely positioned above the scroll view with a transparent background. Its z-index put it above messages, but did not occlude them. Scrolled text could therefore show through the padding, side gaps, and area below the floating composer. Fixed message padding also could not account for every dynamic composer height.

## 4. Selected layout correction and justification

Added a `before` layer to the existing composer container using the page's `bg-paper` token. It covers the complete bottom region, sits behind the existing composer content, and does not receive pointer events. This removes the text leak without adding a visible boundary, gradient, or new wrapper.

The route observes the existing composer container with `ResizeObserver` and writes its measured height plus an 8px clearance to the message scroll container. `MessageList` uses that value as its bottom padding. This follows textarea growth, attachment previews, notices, toolbar wrapping, and viewport changes without scroll-event handlers or polling. Existing spacing remains as a fallback until measurement is available.

## 5. Composer design preservation

The composer element, width, absolute position, padding, border, radius, background, typography, controls, and textarea sizing were not redesigned. Its existing responsive controls and floating surface remain. The only visible content removal is the requested Premium promotional hint.

## 6. Background and theme compatibility

The occlusion layer uses `bg-paper`, which resolves through the existing light and dark theme variables. It covers the parent container's side and bottom gaps and uses `pointer-events-none`. No hardcoded white or black fill, seam-producing border, or gradient was added. Theme behavior was checked in source; live theme switching was not browser-verified.

## 7. Dynamic composer height handling

The measured container height includes the composer and any visible notice, plus its existing safe-area and top/bottom spacing. `ResizeObserver` reacts to layout changes such as textarea expansion, attachment changes, warning visibility, Compare Mode wrapping, canvas width changes, and viewport resizing. No fixed composer-height estimate is used after measurement.

## 8. Scroll behavior and final-message accessibility

The existing scroll owner, scroll-to-bottom logic, and near-bottom guard remain unchanged. The final message receives measured bottom clearance so it can scroll above the composer. The former narrow-screen `last-child` margin workaround was removed because the measured container now accounts for the wrapped toolbar. No new scroll jumps or forced bottom scrolling were introduced.

## 9. Mobile and tablet responsive corrections

The existing flex-wrapped toolbar, container-query ordering, non-shrinking action buttons, minimum-width protections, and safe-area inset remain intact. Measured clearance follows the actual wrapped height. Source behavior was reviewed for narrow widths and canvas-open layouts; visual viewport, virtual keyboard, and touch behavior still need E5 browser verification.

## 10. Prompt history architecture

Prompt history is implemented inside the existing `Composer`. A small chat-domain module stores the navigation transition and the original draft selection. There is no parallel composer, global key listener, new UI control, animation, or state-management dependency.

## 11. Prompt history data source

The conversation route derives history from its existing authorized message query. `getAcceptedPromptHistory` keeps non-empty `user` messages in message order, excludes assistant and system messages, and preserves repeated submissions. Optimistic user messages are marked pending and become eligible only after the existing server function returns an accepted response. Rejected requests remain excluded. Compare Mode contributes its single user message once; assistant generations are excluded.

No prompt table, keystroke storage, account-wide history, additional network request, or database write was added. Existing persisted messages provide the initial history when a conversation is reopened.

## 12. Arrow Up and Arrow Down behavior

Arrow Up from an empty input recalls the newest prompt. From a non-empty draft it starts history only when the caret is collapsed at the start. Further Arrow Up presses move toward older entries and stop at the oldest. Arrow Down moves toward newer entries; moving past the newest restores the original draft and caret. Recalling text never submits it.

History navigation calls `preventDefault()` only when it changes the composer value. Modified keys, composition events, and text selections keep their native behavior.

## 13. Draft preservation behavior

The original draft text and selection are held before history navigation begins, including multiline content and whitespace. Returning past the newest prompt restores both. A user edit to a recalled prompt exits history mode and becomes a normal draft; a later Arrow Up at the start can begin a new navigation session using that edited text as the draft to restore. No historical attachments or tool settings are restored.

## 14. Multiline editing compatibility

When the caret is inside multiline text, Arrow Up and Arrow Down are left to the browser. History can start from a non-empty draft only at the start boundary. While history mode is active, the arrow keys navigate the frozen history snapshot. Shift-modified selection, Ctrl/Alt/Meta combinations, and IME composition are not intercepted.

## 15. Keyboard interaction conflict handling

The handler is attached only to the composer textarea. Existing artifact mention suggestions retain priority for unmodified Arrow Up/Down; when suggestions are active, prompt history does not run. Modified arrows and IME composition are passed through. Model selectors and other controls have no global listener to conflict with their keyboard behavior. Existing Enter, Shift+Enter, and send paths remain in place.

## 16. Conversation isolation

The chat route keys its thread by `conversationId`, and the composer navigation snapshot also records that ID. A conversation change clears any stale navigation snapshot before handling another arrow event. The new-chat route does not pass history to its composer. History therefore comes only from the currently active conversation's authorized message state.

## 17. Compare Mode compatibility

Compare Mode uses the same composer and history list. The server's one-user-message contract is preserved, and assistant responses from each model do not enter history. Recall changes only text; it does not change models, web search, or inference state. The existing comparison columns and independent response heights were not changed.

## 18. Conversation-limit compatibility

Recall and editing do not call a server function or change the persisted user-message count. A rejected optimistic message stays marked unaccepted and is excluded from history. Submission still uses the existing server path and E2 server-side limit enforcement; no secondary submission path or limit change was added. The existing editable draft behavior at the reached limit is preserved.

## 19. Removed Premium promotional copy

Removed `Model premium memakai kredit lebih cepat — pakai Auto →` from `Composer.tsx`, along with its `isPremium` presentation-only lookup and conditional paragraph. A source scan found no remaining occurrence in `src`. Auto selection, Premium classification, entitlement checks, model routing, and credit consumption code were not changed.

## 20. Removed obsolete components and translation keys

The promotional paragraph had no standalone component, translation key, localization entry, or separate style module. Its conditional branch and now-unused Premium lookup were removed. No other Premium entitlement or pricing presentation was removed.

## 21. Additional targeted UI defects discovered and corrected

The static mobile last-message margin workaround and fixed padding variants could not track the real height of notices and expanded attachments. Replaced that workaround with measured clearance. No unrelated alignment, selector, button, or Compare Mode redesign was warranted by source inspection.

## 22. Performance considerations

The change reuses the current conversation message state and adds no network requests, database writes, dependencies, global listeners, scroll handlers, or timers. `ResizeObserver` observes one composer container and only updates a CSS custom property when its measured box changes. Prompt navigation stores a short in-memory snapshot for the active session.

## 23. Acceptance scenario results

| Scenario | Result | Evidence / limit |
| --- | --- | --- |
| A — Long conversation scrolling | Source-level pass | Opaque themed layer and measured clearance implemented; no live browser verification. |
| B — Dynamic composer height | Unit/source pass | `composer-resize` passed; observer covers container height changes. Attachments plus visual occlusion not browser-verified. |
| C — Theme switching | Source-level pass | Layer uses existing theme token; live switch not browser-verified. |
| D — Prompt history navigation | Pass | Unit coverage for newest-to-oldest, oldest boundary, forward navigation, draft restoration, and no submission. |
| E — Original draft restoration | Pass | Multiline whitespace and caret restoration covered by unit test. |
| F — Multiline editing | Pass | Interior caret arrows remain unprevented; modified and composing events remain native. |
| G — Open autocomplete | Pass | Artifact suggestions retain arrow handling and do not replace input with history. |
| H — Conversation switching | Pass | Unit rerender check plus route-keyed conversation source. |
| I — Compare Mode | Pass | A user prompt plus multiple assistant responses yields one history entry; existing compare tests passed. |
| J — Conversation limit | Pass | Existing conversation-limit and notice unit suites passed; no server limit path changed. |
| K — Mobile and tablet | Source-level pass | Flex wrapping, safe-area padding, and measured clearance reviewed; no browser verification. |
| L — Promotional copy | Pass | No match in `src`; no replacement banner. |

## 24. Regression findings and fixes

No regression was found in normal submission, streaming, message hydration, Compare Mode, limit behavior, or artifact mention autocomplete during the focused unit runs. The source changes do not touch search lifecycle, citations, markdown rendering, cancellation, authentication, credit accounting, model routing, or payment code. No production database or deployment operation was performed.

## 25. Modified files

- `src/components/chat/Composer.tsx` — keyboard history, caret/draft handling, autocomplete priority, and promotional copy removal.
- `src/components/chat/MessageList.tsx` — measured bottom-clearance support and a local prompt-acceptance field for optimistic messages.
- `src/lib/chat/prompt-history.ts` — accepted prompt selection and navigation transitions.
- `src/routes/chat/$conversationId.tsx` — active-conversation history source, accepted-message tracking, and composer measurement.
- `src/styles/app.css` — removed the obsolete narrow-screen margin workaround.
- `tests/unit/composer-draft-preservation.test.tsx` — history source, navigation, draft, modifier, composition, and conversation checks.
- `tests/unit/composer-artifact-mentions.test.tsx` — autocomplete priority regression check.
- `docs/e4-report.md` — this completion report.

## 26. Added or removed dependencies

None. No schema or migration was added.

## 27. Verification command results

- `bun x tsc --noEmit` — passed with 0 errors.
- `bun x biome check ./src` — passed; 349 source files checked.
- `bun run build` — passed; Vite production build completed and the RAG worker bundled to 3.32 MB.
- Focused unit tests — 13 files, 82 tests passed. Covered composer draft/history, autocomplete, textarea resize/disable behavior, message scrolling/virtualization/hydration, Compare Mode layout/loading/status, conversation limits/notices, and chat layout.
- `git diff --check` — passed.
- Source scan for the removed Premium sentence — no matches in `src`.
- Playwright or other automated browser QA — not run, as E4 requires.

## 28. Atomic commit hashes

- `e211f09` — `fix(chat): protect messages behind dynamic composer`
- `6bbe27a` — `feat(chat): add per-conversation prompt history`

This report is committed separately from the implementation.

## 29. Remaining limitations and blockers

Desktop/tablet/mobile visual appearance, dark-theme switching, virtual keyboard behavior, and live production interaction remain unverified in a browser. These checks are explicitly deferred to E5. No code blocker remains in the E4 source and focused-test scope.

The worktree already contained local edits to `docs/prompts/p1.md` through `docs/prompts/p6.md` before implementation. They were left untouched and excluded from the E4 implementation commits.

## 30. Phase E5 readiness

E4 implementation and local verification are complete. E5 can perform the required live browser review and production release checks. No deployment was started, and this work did not alter the hosting or database configuration.
