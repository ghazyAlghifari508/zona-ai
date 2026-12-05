# P1 conversation-history investigation evidence

## Code-proven failure path

- `src/routes/chat/$conversationId.tsx` fetched messages from the route loader and retained route matches for 30 seconds (`staleTime: 30_000`). Sidebar hover preloads the route. A preload can therefore save an empty message snapshot before the first send.
- Successful Single Chat, Compare, retry, and artifact flows then fetched persisted messages into component-local state only. No conversation message cache existed, and the route cache was not invalidated on persistence.
- Returning within the route stale interval could reuse the preloaded empty loader result. `ConversationRoute` already keys `ChatThread` by `conversationId`; this remount does not invalidate the loader cache. `useState` initialized only once from that cached result. The failure is intermittent because it depends on preload timing, route cache freshness, and navigation timing.
- TanStack Router’s installed loader implementation and its current documentation confirm route-loader caching and preload freshness. The failure path is proven from code, but an incident-specific production reproduction was not available: no user conversation IDs or persisted/rendered message counts were inspected. No database rows or private prompt text were read or modified.

## Other hypotheses and lifecycle evidence

- `src/server/core/messages.ts` verifies session ownership and scopes messages, generation runs, sources, attachments, artifacts, and mentions to conversation ID. Messages are sorted by `createdAt`, then `id`.
- Persistence callback ordering remains a separate hypothesis. `sendMessageCore` and Compare generation write assistant messages/generation rows before streaming, then async SDK completion callbacks persist final content/status. Repository behavior supports the possibility of post-stream refresh observing intermediate state, but no standalone production persistence-lag reproduction was observed. The implementation now polls only while cached message data reports an active generation and force-reconciles on stream/stop/retry completion; no arbitrary wait was added.
- `hydrateMessages` correctly groups existing completed Compare runs, but did not mark active persisted Single or Compare generations as streaming. A new deterministic unit regression reproduced the missing active state; hydration now marks active Single and Compare messages as streaming.
- The keyed route component was already isolating local state by conversation ID. All new message query keys include both user ID and conversation ID; late route/query responses remain scoped to that key and are ignored when a newer cache snapshot exists.

## Architecture and UI

- Message history now uses a TanStack Query cache keyed by `['conversation-messages', userId, conversationId]`. Route loader seeds only absent or empty cache from non-empty persisted loader results; loader cache is explicitly reloaded on later navigation. Local optimistic/streaming updates write to this same query key. Stream completion, stop, retry and artifact persistence force revalidation.
- A result that began before a newer local cache write is not accepted unless it is an explicit post-mutation refresh. Reconciliation uses stable persisted message and generation IDs; streaming and artifact-in-progress optimistic entries remain until matching server records appear. No text-content dedupe.
- Confirmed empty conversations render no central hero. Initial/pending empty data renders a small reduced-motion-aware skeleton. Fetch failure renders a retry state rather than empty state. Composer send is blocked while a route navigation or unresolved empty message load is pending.
- Existing welcome page `/`, composer placeholder, Compare Card dimensions, virtualization, and scroll ownership remain unchanged.

## Component discovery

- Reused existing `src/components/ui/button.tsx` for a retry control and existing semantic theme tokens (`bg-paper`, `bg-pure-white`, `text-stone`, `text-ink`, hairline) for light/dark states.
- The repository has no Skeleton primitive. Checked shadcn/ui Skeleton docs: https://ui.shadcn.com/docs/components/skeleton. A minimal static/pulse-only semantic skeleton was necessary; no new dependency was added. Checked HeroUI Skeleton docs: https://www.heroui.com/docs/react/components/skeleton; its default shimmer is inconsistent with the no-shimmer constraint and the dependency is absent.

## Existing tests reviewed

- `tests/unit/conversation-hydration.test.ts`: message metadata, Compare grouping, artifacts, mentions.
- `tests/integration/conversations.test.ts`: ordered retrieval and ownership.
- `tests/integration/compare.test.ts`: Compare persistence, stop and retry.
- Before P1, no route-cache/navigation test existed.

## Verification evidence (P1, no browser QA)

- `bun x tsc --noEmit`: exit 0.
- `bun x biome check ./src`: exit 0; 4 pre-existing `noImportantStyles` warnings in `src/styles/app.css` reduced-motion block only.
- Full unit + integration run on HEAD (after `9632ca0`): 167 files passed, 4 skipped (pre-existing `.skip`); 1233 tests passed, 44 skipped, 0 failed. One earlier run showed 3 flaky failures in `conversations`, `rate-limit`, `search` that did not reproduce on rerun (shared dev DB interference); reran twice to confirm.
- Compare/artifact fixture drift resolved by swapping retired `cent-ai/qwen3.8-flash` for active `gcli/grok-4.7` (same credit cost 6, balanced tier) across 6 integration files (commit `2be40fb`). Previously 7 tests failed in `compare.test.ts` and `artifact.test.ts`.
- Regression added and verified red-then-green: sidebar delete clears cached messages for the deleted conversation (`d6033f9`, `ecc0352`); sign-out redirect to `/auth/sign-in` via full reload that discards the in-memory cache (`9632ca0`).
- Auth/ownership: `getMessagesCore` returns 403 for other owners and 404 for missing conversations (`tests/integration/conversations.test.ts`). The client loader does not swallow these errors into an empty list: verified by reading the code only; no route-loader unit test exists in this repo, so this path is not covered by a test.
- Browser QA (Playwright, automation, screenshots, manual navigation) was NOT run for P1; it stays scheduled for P7.
