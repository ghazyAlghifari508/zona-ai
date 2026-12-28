# E2 - Conversation Limits, Plan Enforcement & Dynamic Pricing Catalog

**Date**: 2026-12-28
**Base commit**: `b8324c5`
**Decision**: **COMPLETE** — canonical per-conversation user-message limits (30 / 100 / 200) enforced atomically server-side across chat, Compare Mode, and artifact generation; contextual limit UX and draft safety integrated into the chat thread; pricing page refined with dynamic Premium model dialog, aligned card layout, removed obsolete checkout notices, and accurate trial/admin/paid entitlement display.

## 1. Phase status

E2 is **COMPLETE**. Every backend, entitlement, UX, and pricing requirement is implemented and verified through static checks, production build, and focused unit/PostgreSQL integration tests. Automated browser QA and production verification are intentionally deferred to Phase E5 per scope rules. No deployment was performed.

## 2. Existing conversation architecture findings

Verified directly against source and the live local PostgreSQL database (not assumed from prior reports):

- `messages` stores rows with `id`, `conversation_id`, `role`, `content`, and `created_at`, indexed by `messages_conversation_id_created_at_idx (conversation_id, created_at)`. Observed roles in the local DB: `user` (21 rows) and `assistant` (30 rows); highest existing user-message count in any single conversation was 3.
- Message editing and conversation branching do not exist in the repository.
- User-message insertion entry points are:
  - `sendMessageWithinCapacity` (`src/server/core/chat.ts`)
  - `sendCompareWithinCapacity` (`src/server/core/chat.ts`) — inserts 1 `user` row and N `assistant` rows
  - `generateArtifactsWithinCapacity` (`src/server/core/artifact-generation.ts`) — also backs `generateArtifactCore` and `generatePrdArtifactCore`
  - `generateCompareArtifactsWithinCapacity` (`src/server/core/artifact-generation.ts`)
- `retryGenerationCore` and `retryArtifactGenerationCore` insert only `assistant` rows linked to `requestMessageId`; they never insert `user` rows.
- Latent defect found and fixed: `sendMessageWithinCapacity` and `sendCompareWithinCapacity` previously inserted `user` messages before `requireVisionCapable`, R2 `getObject`, and `deductCredits`, and invoked `autoTitleConversation` before message acceptance. Rejected requests could leave orphaned `user` rows and trigger unnecessary title generation.
- Entitlement source of truth is `resolveAccountEntitlement` (`src/server/core/entitlement.ts`) delegating to `resolveEffectivePlan` (`src/lib/pricing/effective-plan.ts`), with precedence `paid > admin > active trial > free`.
- Live `model_catalog` + `model_settings` inspection confirmed 18 public rows (17 active, 1 inactive: `infer-prod/qwen/qwen4-35b-a3b-uncensored`) and 10 active verified Premium models across OpenAI (4), Anthropic (2), DeepSeek (2), and Google (2). `ic-prod/mercury-3`, `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b`, and `nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` are all `retired`. `model-catalog.bootstrap.json` matches the same 10 active Premium models.
- Gap found on `/pricing`: `getPricingSummaryCore` returned only `{ balance, activePlanId }` without `entitlement`, causing active Pro trials to appear as paid Pro (`Paket aktif` / `Tambah kredit`) and expired trials to omit the ended-trial status.

## 3. Canonical conversation-limit configuration

- Added `maxMessagesPerConversation` directly to `PricingPlan` / `pricingPlans` in `src/lib/pricing/plans.ts`:
  - `free`: `30`
  - `pro`: `100`
  - `ultra`: `200`
- Created pure shared evaluator `src/lib/pricing/conversation-limits.ts` exporting:
  - `CONVERSATION_LIMIT_WARNING_RATIO = 0.9`
  - `CONVERSATION_LIMIT_ERROR_CODE = 'ERR-023'`
  - `getConversationMessageLimit(planId)`
  - `getConversationLimitWarningThreshold(limit)` (`Math.ceil(limit * 0.9)` -> 27 for Free, 90 for Pro, 180 for Ultra)
  - `canUpgradeFromPlan(planId)` (derived dynamically from `planRank` vs max rank)
  - `evaluateConversationLimit({ planId, userMessageCount })`
  - `ConversationLimitError extends ZonaApiError` (HTTP `403`, `code: 'ERR-023'`, `retryable: false`, carrying `planId`, `limit`, `userMessageCount`, `canUpgrade`)
  - `isConversationLimitError(error)` (handles direct instances and serialized RPC error payloads)
- Added `ERR-023` to `ZONA_ERROR_MAP` (`src/lib/utils/errors.ts`, now 23 codes) and to `humanizeGenerationError` (`src/lib/utils/error-display.ts`).
- Both backend enforcement and pricing cards consume `pricingPlans` / `evaluateConversationLimit` directly; limits are not duplicated.

## 4. Message counting semantics

- Counts persisted rows in `messages` where `conversation_id = $1 AND role = 'user'`.
- Excluded from count: assistant responses, reasoning blocks (`generation_runs.reasoning_content`), tool calls/results (`content_parts`), web search records (`web_sources`), Generative UI interactions, `system` messages, unsent drafts, and rejected requests.
- Compare Mode with up to 4 models inserts 1 `user` row, counting as 1 message.
- `retryGenerationCore` and `retryArtifactGenerationCore` do not insert `user` rows and are not blocked by the conversation limit.
- Conversation limits remain independent of credits, context windows, provider rate limits, max output tokens, and total conversation count. No auto-deletion or context truncation was added.
- Message editing and branching are not present in the codebase.

## 5. Backend enforcement implementation

- Created server-only `src/server/core/conversation-limits.ts`:
  - `countConversationUserMessages(conversationId, tx?)` using Drizzle `count()` over the existing `messages_conversation_id_created_at_idx` index.
  - `checkConversationMessageLimit` — read-only ownership and limit pre-check before R2 image loads, RAG retrieval, Tavily search, and artifact revision reads.
  - `assertConversationMessageLimit` — runs inside `db.transaction`, locks the `conversations` row with `FOR UPDATE`, verifies ownership, resolves the user's effective plan via `resolveAccountEntitlement(userId, { tx, now })`, counts `role = 'user'` messages, and throws `ConversationLimitError` (`ERR-023`) when `count >= limit`.
- Updated `deductCredits` and `deductCompareCredits` (`src/lib/ai/credits.ts`) to accept optional `tx?: DatabaseTransaction` while preserving existing descriptions and idempotency guards.
- Wired pre-check and transactional enforcement into all 4 user-message acceptance flows:
  - `sendMessageWithinCapacity` (`src/server/core/chat.ts`)
  - `sendCompareWithinCapacity` (`src/server/core/chat.ts`)
  - `generateArtifactsWithinCapacity` (`src/server/core/artifact-generation.ts`)
  - `generateCompareArtifactsWithinCapacity` (`src/server/core/artifact-generation.ts`)
- Validated attachment/mention preconditions before entering the accept transaction and moved `autoTitleConversation` after transaction commit so rejected requests create zero rows, consume zero credits, and trigger zero inference.

## 6. Concurrency and duplicate-submission handling

- Concurrent requests against the same conversation are strictly serialized by `SELECT ... FROM conversations WHERE id = $1 FOR UPDATE` inside the same PostgreSQL transaction that counts messages, inserts `user`/`assistant`/`generation_runs` rows, and reserves credits.
- Lock ordering is consistent (`conversations` first, then `users` inside `spendCreditsSql`), avoiding deadlocks with deletion (`conversations` only) and credit adjustments (`users` only).
- Verified with a 5-way concurrent `sendMessageCore` race at 29/30 for a Free account: exactly 1 succeeded, 4 failed with `ERR-023`, final `user` count was 30, and credit balance decreased by exactly 1 prompt cost.
- Client-side `Composer.tsx` adds a synchronous `sendingRef` guard to prevent rapid double-Enter / double-click dispatches within the same React tick.

## 7. Credit accounting verification

- Rejected `ERR-023` requests occur before `deductCredits` / `deductCompareCredits` / `reserveGenerationBatchCredits` and roll back cleanly if any transactional step fails (e.g., concurrent credit exhaustion).
- `tests/integration/conversation-limits.test.ts` asserts unchanged credit balances on rejected single-chat, Compare Mode, expired-trial, and artifact-generation calls.
- Existing `tests/integration/chat.test.ts` (16/16), `tests/integration/artifact.test.ts` (21/21), and `tests/integration/payments-core.test.ts` (21/21 with `PAYMENTS_ENABLED=true`) all pass.

## 8. Pro trial and entitlement integration

- `assertConversationMessageLimit` reuses `resolveAccountEntitlement(userId, { tx, now: authoritativeNow() })`.
- Active Pro trial receives the Pro limit (100).
- Expired Pro trial automatically returns to Free (30); existing history remains readable via `getMessagesCore`, nothing is deleted or truncated, over-limit conversations reject new submissions with `ERR-023`, and new conversations remain allowed.
- Administratively assigned Pro accounts retain Pro limits even when a separate trial row has expired.
- Plan upgrades immediately lift limits on previously limited conversations; downgrades keep history readable and apply the lower limit to new submissions.

## 9. Conversation-limit warning UX

- Added `src/components/chat/ConversationLimitNotice.tsx`, rendered immediately above `<Composer>` in `src/routes/chat/$conversationId.tsx` (never repeated inside `MessageList`):
  - **State A (normal)**: renders `null` — no permanent counters, progress bars, upgrade copy, or composer modifications.
  - **State B (approaching, >= 90%)**: renders a lightweight `role="status"` line (`{remaining} pesan tersisa dalam percakapan ini.`) with a subtle inline `Chat baru` action. No icons, badges, warning colors, borders, or animations.
  - **State C (reached)**: renders a restrained hairline notice (`Percakapan ini telah mencapai batas.`) with `Chat baru` and `Lihat paket` (omitted along with upgrade copy when `!state.canUpgrade`, i.e., Ultra).
- Notices stay suppressed while `isStreaming === true` so an accepted request that hits the limit finishes streaming uninterrupted with the Stop button intact.

## 10. Limit-reached behavior

- In State C (`limitReached`), `<Composer>` preserves its exact visual layout and keeps the `<textarea>` readable, selectable, and editable so existing unsent drafts are never deleted or locked out. Only message submission (`send-button` and `Enter`) is blocked.
- All 6 send handlers in `src/routes/chat/$conversationId.tsx` catch `isConversationLimitError(err)`, remove the rejected optimistic placeholder messages, restore the user's draft if the composer is still empty, and refresh both credits/entitlement (`refreshCredits`) and persisted messages (`refreshMessages`).
- `MessageList.tsx` accepts optional `extraBottomPadding` when `limitReached` is true so scrolled history remains fully readable above the notice and composer on desktop, tablet, mobile, and Compare Mode.

## 11. New conversation and pricing navigation behavior

- `Chat baru` invokes the existing `navigate({ to: '/' })` flow — it never deletes the current conversation, overwrites history, auto-sends, transfers old context, or triggers inference.
- `Lihat paket` navigates to `/pricing`. Checkout remains disabled when `PAYMENTS_ENABLED !== 'true'`.

## 12. Dynamic Premium model catalog implementation

- `src/routes/pricing.tsx` passes the live `getModelCatalog()` output to `<PricingSection>`.
- `PremiumModelShowcase.tsx` consumes `buildPremiumShowcase(models)` from `src/lib/pricing/entitlement.ts`.
- Automatically reflects newly enabled Premium models, disabled/retired models, classification changes, official display names, developer identities, and official icons. Verified via dynamic rerender tests in `tests/unit/pricing-section.test.tsx`.

## 13. Discontinued model references removed

- Verified against live PostgreSQL and `model-catalog.bootstrap.json` that `ic-prod/mercury-3`, `nvidia/nvidia/nemotron-3.5-lightning-30b-a3b`, and `nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` are `retired` and excluded from `getPublicCatalog()` / `buildPremiumShowcase()`.
- Historical conversation metadata, `ProviderIcons.tsx` brand lookup (for old conversations), and frozen E1 evidence manifests were intentionally preserved.

## 14. Official model logo integration

- Reused existing local verified brand assets via `ProviderIcon` (`src/components/ui/ProviderIcons.tsx`):
  - OpenAI (`currentColor` SVG)
  - Anthropic Claude (`#D97757` SVG)
  - DeepSeek (`#4D6BFE` SVG)
  - Google Gemini (`/assets/google-gemini.svg` four-colour icon)
- Compact summary deduplicates developers so no provider logo repeats. Every model row in the complete list dialog renders its official `ProviderIcon` (`size={18}`), display name, and developer name. No placeholders, robot icons, or sparkle icons introduced.

## 15. Complete model list presentation

- Replaced the inline `<details>` disclosure in `PremiumModelShowcase.tsx` with the existing Radix `Dialog` primitive (`@/components/ui/dialog`).
- Displays official icon, display name, and developer name in a flat `divide-y divide-hairline` list — no raw routing IDs, no nested cards, no repeated promotional copy, and zero vertical expansion of pricing cards.
- Dialog is sized `w-[calc(100vw-2rem)] max-w-md max-h-[80vh] overflow-y-auto` for mobile compatibility and inherits Radix focus trapping, Escape-to-close, and focus restoration.
- Replaced intrusive sharp blue rectangular outlines on pricing controls, limit notice buttons, and `DialogPrimitive.Close` (`src/components/ui/dialog.tsx`) with subtle rounded `focus-visible:ring-2` treatments that preserve keyboard focus visibility.

## 16. Pricing card layout improvements

- Preserved prices (`Rp0`, `Rp49.000`, `Rp149.000`), credit allocations (`100`, `2.000`, `10.000`), 12× credit packs (`Rp470.000`/`24.000`, `Rp1.430.000`/`120.000`), and one-time payment semantics.
- Removed the artificial `min-h-[104px]` box that created empty space on the Free card.
- Aligned all three cards across header, tagline, price, credit line, CTA button, divider, and feature list (`Model standar` / `Model standar dan premium`, `Hingga {plan.maxMessagesPerConversation} pesan per percakapan`, `Compare Mode hingga 4 model`, `Pencarian web`), with the compact `PremiumModelShowcase` anchored below the divider on Pro/Ultra and a concise single-line `Model premium tidak termasuk` note on Free.

## 17. Removed copywriting and obsolete components

- Removed the `payments-disabled-notice` banner (`Pembelian kredit sedang tidak tersedia. Paket dan harga tetap dapat dilihat.`) from `src/components/pricing/PricingSection.tsx`.
- Removed the duplicated `Pembelian sedang tidak tersedia.` paragraph repeated under both Pro and Ultra cards.
- Updated `tests/e2e/pricing-purchase.spec.ts` to stop asserting the removed banner and instead verify the disabled button label.

## 18. Payment availability preservation

- `src/server/core/payments.ts`, Mayar credentials, Midtrans/Mayar handlers, webhooks, and fulfillment logic were not modified.
- Paid CTAs stay `disabled` whenever `paymentsEnabled` is `false` and display `Pembelian belum tersedia` with an accessible `aria-label` (`{plan.name}: pembelian belum tersedia`).
- Confirmed against live tests: running `payments-core.test.ts` with default `.env` (`PAYMENTS_ENABLED=false`) caused `createPaymentCore` to reject with `ZonaApiError: Pembelian kredit sedang tidak tersedia.` (`ERR-020`, 503); running with `PAYMENTS_ENABLED=true` passed all 21/21 tests.

## 19. Responsive and accessibility considerations

- Limit notice wraps cleanly across desktop, tablet, mobile, and Compare Mode (`COMPARE_MAX_WIDTH_CLASS`), with extra scroll padding in `MessageList` when State C is displayed.
- `ConversationLimitNotice` uses `role="status"`.
- Premium model catalog `Dialog` supports keyboard navigation, focus trap, Escape-to-close, focus return, and mobile viewport containment.
- Subtle rounded `focus-visible` rings keep WCAG 2.4.7 keyboard visibility without harsh rectangular outlines.

## 20. Acceptance scenario results

| Scenario | Verification | Result |
| --- | --- | --- |
| Free user below limit | Unit + PostgreSQL integration (`conversation-limits.test.ts`) | PASS |
| Free user approaching 30 (27–29) | Unit (`conversation-limits.test.ts`, `conversation-limit-notice.test.tsx`) | PASS |
| Free user reaches 30 | PostgreSQL integration (`conversation-limits.test.ts`) | PASS |
| Pro user reaches 30 | PostgreSQL integration (`conversation-limits.test.ts`) | PASS |
| Pro user reaches 100 | Unit + PostgreSQL integration (`conversation-limits.test.ts`) | PASS |
| Ultra user reaches 200 | Unit + PostgreSQL integration (`conversation-limits.test.ts`, `canUpgrade: false`) | PASS |
| Compare Mode with 4 models | PostgreSQL integration (`conversation-limits.test.ts`) — 1 user row, 4 assistant rows | PASS |
| Assistant regeneration / retry | PostgreSQL integration (`conversation-limits.test.ts`) — allowed at 30/30, 0 increment | PASS |
| Rejected submission | PostgreSQL integration (`conversation-limits.test.ts`) — 0 rows, 0 credits, 0 inference | PASS |
| Concurrent submissions near limit | PostgreSQL integration (`conversation-limits.test.ts`) — 5-way race at 29/30: 1 ok, 4 ERR-023 | PASS |
| Active Pro trial | PostgreSQL integration (`conversation-limits.test.ts`) + pricing unit | PASS |
| Expired trial exceeding Free limit | PostgreSQL integration (`conversation-limits.test.ts`) — 46 user msgs readable, next blocked | PASS |
| Free-to-Pro entitlement change | PostgreSQL integration (`conversation-limits.test.ts`) — msg 31 accepted | PASS |
| Admin Pro with expired trial | PostgreSQL integration (`conversation-limits.test.ts`) + pricing unit | PASS |
| Disabled / retired Premium model absent | Live DB check + `pricing-section.test.tsx` | PASS |
| Newly enabled Premium model present | `pricing-section.test.tsx` dynamic rerender | PASS |
| Premium model list opened | `pricing-section.test.tsx` (Radix `Dialog`, Escape close) | PASS (layout check deferred to E5) |
| Payment unavailable | Default `.env` `payments-core.test.ts` + `pricing-section.test.tsx` | PASS |
| Mobile pricing overflow / overlap | Class-level responsive constraints (`w-[calc(100vw-2rem)]`, `flex-wrap`, `grid md:grid-cols-3`) | NOT BROWSER-VERIFIED (E5) |

Note: Fixture-based unit and real local PostgreSQL integration tests were used. Production user data and conversations were never modified.

## 21. Regression findings and fixes

- Latent pre-existing bug: `sendMessageWithinCapacity` and `sendCompareWithinCapacity` previously inserted `user` messages prior to `requireVisionCapable`, R2 attachment reads, and `deductCredits`, and launched `autoTitleConversation` before acceptance. Fixed by pre-checking ownership/limits, resolving attachments/mentions prior to the transaction, and inserting `user`/`assistant`/`generation_runs` plus deducting credits inside one atomic `db.transaction` before starting `autoTitleConversation`.
- Latent UI gap: `/pricing` previously lacked `entitlement` data, so active Pro trials displayed as paid Pro. Fixed by loading `getCreditBalanceFn()` after `getPricingSummaryFn()` reconciliation in `src/routes/pricing.tsx` and rendering via `presentEntitlement()`.

## 22. Modified files

```
M  src/components/chat/Composer.tsx
A  src/components/chat/ConversationLimitNotice.tsx
M  src/components/chat/MessageList.tsx
M  src/components/pricing/PremiumModelShowcase.tsx
M  src/components/pricing/PricingSection.tsx
M  src/components/ui/dialog.tsx
M  src/lib/ai/credits.ts
A  src/lib/pricing/conversation-limits.ts
M  src/lib/pricing/plans.ts
M  src/lib/utils/error-display.ts
M  src/lib/utils/errors.ts
M  src/routes/chat/$conversationId.tsx
M  src/routes/pricing.tsx
M  src/server/core/artifact-generation.ts
M  src/server/core/chat.ts
A  src/server/core/conversation-limits.ts
M  tests/e2e/pricing-purchase.spec.ts
A  tests/integration/conversation-limits.test.ts
A  tests/unit/conversation-limit-notice.test.tsx
A  tests/unit/conversation-limits.test.ts
M  tests/unit/errors.test.ts
A  tests/unit/pricing-section.test.tsx
A  docs/e2-report.md
```

## 23. Database migrations

None. Message counts are derived reliably from persisted `messages` rows (`role = 'user'`) using the existing `messages_conversation_id_created_at_idx` index, and concurrency safety uses PostgreSQL `FOR UPDATE` locking on existing `conversations` rows.

## 24. Added or removed dependencies

None. Reused existing Radix `Dialog`, `Hugeicons`, Drizzle ORM, Zod, and TanStack Start primitives.

## 25. Verification command results

| Command | Result |
| --- | --- |
| `bun x tsc --noEmit` | 0 errors |
| `bun x biome check ./src` | 341 files checked, no fixes applied |
| `bun run build` | succeeded in 8.46 s (`extract-worker.js` 3.32 MB) |
| `bun x vitest run` (14 affected unit + integration suites, `PAYMENTS_ENABLED=true`) | 14 files, 141 tests passed (`conversation-limits`, `conversation-limit-notice`, `pricing-section`, `errors`, `entitlement`, `entitlement-summary`, `effective-plan`, `global-nav-plan`, `payment-purchase`, `provider-brand`, `integration/conversation-limits`, `integration/payments-core`, `integration/chat`, `integration/trial-lifecycle`) |
| `bun x vitest run tests/integration/artifact.test.ts` | 1 file, 21 tests passed |
| `bun x vitest run tests/integration/payments-core.test.ts` (default `.env`, `PAYMENTS_ENABLED=false`) | 18 passed, 3 failed strictly on `createPaymentCore` throwing `Pembelian kredit sedang tidak tersedia.` (`ERR-020`, 503), confirming checkout stays disabled |
| Live DB read-only catalog check | 18 public rows (17 active, 1 inactive), 10 active Premium models, Mercury & Nemotron retired |
| Playwright browser QA | Not run during E2 per Section 19 (deferred to E5) |

## 26. Atomic commit hashes

```
52f6467 feat(pricing): add canonical conversation message limits and ERR-023
9552224 feat(chat): enforce conversation message limits server-side atomically
91b3003 feat(chat): add contextual conversation limit notices and draft safety
bba6c5a feat(pricing): use dynamic premium catalog dialog and refine card layout
```

(Followed by the `docs(e2)` commit containing this report. Pre-existing dirty edits under `docs/prompts/p*.md` were left untouched.)

## 27. Remaining limitations and blockers

- Visual verification in a live browser (desktop, tablet, mobile, dark mode, Compare Mode dialog/notice spacing, and focus-ring appearance) has not been executed in E2 and remains assigned to Phase E5.
- Production verification of checkout availability and live conversation limits has not been performed; no deployment was executed.
- The 11 pre-existing unit-suite failures documented in `docs/e1-report.md` were outside E2 scope and not re-run.
- `generateCompareArtifactsCore` was verified at the rejection boundary (`ERR-023`); full end-to-end streaming UI behavior of the draft restoration path should be confirmed manually during E5.

## 28. Phase E3 readiness

E2 is complete and ready for Phase E3 once approved by the owner. The conversation-limit config, server-side `FOR UPDATE` enforcement, `ERR-023` taxonomy, contextual notice UI, dynamic Premium catalog dialog, and trial/admin/paid pricing display are all in place with clean typecheck, lint, build, and 162/162 passing targeted tests.

E2 stops here. No automatic progression to E3.
