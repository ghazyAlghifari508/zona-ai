# T1 — Admin-Granted Pro, Automatic 7-Day Pro Trial & Entitlement Lifecycle Report

**Status: PASS (local)** — core entitlement lifecycle implemented and verified
deterministically and live in the local browser (§19). Seven-day *elapsed* production
expiry is **PENDING** (not observed; deterministic clock only). Production migration and
the production account grant were intentionally not executed.

## 1. Existing entitlement architecture assessment — PASS

- `users.plan_id` (`free` | `pro` | `ultra`, CHECK constraint) was the single stored package,
  written by payment settlement (`src/server/core/payment-settlement.ts`) with monotonic
  upgrade semantics.
- `users.credits` was a single integer balance; `credit_transactions` recorded ledger rows
  (`usage`, `refund`, `purchase`, `adjustment`, `refill`).
- Premium gating: `creditTier === 'premium'` in `src/lib/pricing/entitlement.ts`
  (`assertModelEntitlement`, `isEntitledToModel`) and `hasPremiumAccess(planId)` in
  `src/lib/pricing/plans.ts`, consumed by `src/server/core/inference-model.ts`.
- Account plan read: `src/server/core/entitlement.ts` `getAccountPlanAndCredits` returned
  `users.plan_id` directly.
- Admin primitives existed: `requireAdminSession`, `audit_logs` + `createAuditMetadata`,
  admin users page (`src/routes/admin/users.tsx`), admin credit adjustment.
- Conclusion: extended the existing package/credit architecture rather than creating a
  parallel system. `users.plan_id` remains the paid-package entitlement; trial and admin
  grants are separate sources merged by one resolver.

## 2. Final entitlement representation — PASS

- `trial_entitlements` (PK `user_id`): `plan_id`, `started_at`, `expires_at`,
  `credits_granted`, `created_at`. PK gives idempotent one-trial-per-account.
- `admin_entitlement_grants`: `id`, `user_id`, `plan_id`, `granted_by_user_id`,
  `granted_by_email`, `reason`, `granted_at`, `revoked_at`, `revoked_by_email`; partial
  unique index `admin_entitlement_grants_live_unique` on `(user_id) WHERE revoked_at IS NULL`.
- `users.trial_credits integer NOT NULL DEFAULT 0` (CHECK `>= 0`): the spendable trial
  credit bucket; `users.credits` remains total stored credits.
- Effective plan is derived, never stored, by
  `src/lib/pricing/effective-plan.ts` `resolveEffectivePlan({ storedPlanId, trial,
  adminGrant, now })` (pure, injectable clock). `source` reports `paid | admin | trial | free`.
- Server read: `src/server/core/entitlement.ts` `resolveAccountEntitlement(userId, { now })`
  returns `{ planId, credits (spendable), source, trialActive, trialStartedAt,
  trialExpiresAt, trialExpired, trialCredits, adminGranted, adminPlanId }`.
  `getAccountPlanAndCredits` delegates to it, so every existing inference caller resolves
  the effective plan without edits.

## 3. Trial activation mechanism — PASS

- Better Auth `databaseHooks.user.create.after` in `src/lib/auth/auth.ts` calls
  `initializeTrialAfterAccountCreation(user.id)` (never throws into sign-up).
- `src/server/core/trial.ts` `initializeTrialForNewAccount(userId, now)` runs one
  transaction: `INSERT trial_entitlements ... ON CONFLICT (user_id) DO NOTHING RETURNING`,
  and only when the row was actually inserted updates `users.credits + 300`,
  `users.trial_credits + 300` and inserts a `credit_transactions` row (`type: 'trial_grant'`).
- Login/refresh/OAuth repeat/session renewal/profile update/identity link never call this
  hook, and the PK guard makes repeats and concurrent callbacks safe.
- Existing accounts are never retroactively granted a trial (no backfill migration).

## 4. Trial duration configuration — PASS

`TRIAL_DURATION_HOURS = 168` in `src/lib/pricing/plans.ts`; expiry derived from the
authoritative server activation instant via `trialExpiresAtFrom(startedAt)` in UTC arithmetic.

## 5. Trial credit configuration — PASS

`TRIAL_CREDITS = 300` in `src/lib/pricing/plans.ts` (single central constant; frontend,
registration hook and backend all read it).

## 6. Credit accounting behavior — PASS

- Consumption priority: **trial credits first, permanent credits last** (`spendCreditsSql`
  in `src/lib/ai/credits.ts`). `trial_credits` is decremented by
  `LEAST(trial_credits, amount)` and `credits` by the full amount in one guarded statement
  (`WHERE spendable >= amount`), so deduction stays atomic and non-negative.
- Expired trial credits are unusable: once `trial_entitlements.expires_at <= now`, the
  resolver excludes stored `trial_credits` from the spendable balance, and the next
  deduction zeroes `trial_credits` while only charging permanent credits.
- Refunds restore `trial_credits` first, capped at the granted amount; an expired trial
  cannot convert restored trial credits into spendable permanent credits (the resolver keeps
  them locked).
- Compare Mode uses the same `spendCreditsSql` path (`deductCompareCredits`,
  `reserveGenerationBatchCredits`), so trial-first ordering applies identically.
- `users.credits` remains total stored credits; UI balance is the resolver's spendable
  `credits` (permanent + non-expired trial). Ledger records the transaction and
  `balance_after`.
- Inference prices and paid plan allocations were not changed.

## 7. Expiration enforcement mechanism — PASS

- Authoritative server clock in `src/lib/pricing/clock.ts` (`authoritativeNow`, test-only
  `setEntitlementClock`); no browser clock, no cron, no worker.
- Trial valid strictly while `now < expiresAt`; at/after expiry the resolver returns Free
  (unless a paid/admin entitlement exists). Evaluated on every account-state read
  (`resolveAccountEntitlement`, `getAccountPlanAndCredits`, credit balance, pricing summary,
  payment result, inference).
- Cached session cannot extend access because the plan is resolved server-side per request.

## 8. Entitlement precedence — PASS

`paid package` > `admin grant` > `trial` via `highestPlan` in `resolveEffectivePlan`:
- Expired trial never downgrades a paid or admin entitlement.
- Admin grant does not convert an account into a trial account.
- Ultra is preserved (never reduced to Pro).
- Single resolver shared by model gating, credits, pricing and UI; no client-supplied plan,
  expiry or balance is trusted.

## 9. Free plan restoration behavior — PASS

At expiry with no other entitlement: effective plan Free, `assertModelEntitlement` rejects
premium models with `ERR-022` (403), remaining trial credits become unavailable, permanent
credits intact, conversations/messages/visualizations untouched (no deletes), Free models
continue, no automatic Free credit reset or duplicate grant. Model selector already disables
premium options and shows a "choose another model" hint when the selected model is premium
and the effective plan lacks premium access (existing `ModelSelector` behavior driven by
`hasPremiumAccess(planId)`; no silent substitution happens server-side).

## 10. Administrative Pro grant mechanism — PASS

- Server core: `src/server/core/admin-entitlement.ts` — `resolveUniqueUserByEmail` (exact,
  case-insensitive whole-string email; 0 matches → 404, >1 matches → 409, no write),
  `resolveAdminGrantTargetCore` (read-only preview), `grantAdminProCore` (idempotent insert
  with `ON CONFLICT DO NOTHING`; audit `entitlement.grant`; never changes credits or role;
  never writes `users.plan_id`), `revokeAdminProCore` (sets `revoked_at`; audit
  `entitlement.revoke`).
- Server functions: `src/server/functions/admin-entitlement.ts` — `resolveAdminGrantTargetFn`,
  `grantAdminProFn`, `revokeAdminProFn` (admin-guarded through `requireAdminSession`,
  Zod-validated, never public).
- Browser UI: `src/routes/admin/users.tsx` row menu actions **"Beri Pro permanen"** and
  **"Cabut hibah Pro"** open a confirm dialog showing the target user and requiring the
  operator to retype the exact target email; uses existing Admin table/dialog/menu
  primitives; no new page.
- Local CLI: `src/lib/db/entitlement-cli.ts` (`grant|revoke|show <email> [reason]`,
  requires an admin operator via `ENTITLEMENT_CLI_ADMIN_EMAIL` or first `ADMIN_EMAILS`).
- Audit labels added in `src/lib/admin/audit-activity.ts`.
- Production grant was **not** executed (V1).

## 11. Exact target identity verification requirements — PASS

The browser path resolves the target from an exact, unique email match; the confirm dialog
re-verifies the resolved user id matches the row and requires typing the exact email.
Operator must be an authenticated `role = 'admin'` account (existing `requireAdminSession`).
No admin role is assigned to the target.

## 12. Migration files and compatibility assessment — PASS

- `0027_yummy_nightcrawler.sql`: creates `trial_entitlements` and `admin_entitlement_grants`
  with FKs, CHECKs, indexes (including the partial live-grant unique index).
- `0028_silky_nextwave.sql`: `ALTER TABLE users ADD COLUMN trial_credits integer DEFAULT 0 NOT NULL`
  + CHECK `trial_credits >= 0`.
- Additive only; no data backfill; existing accounts stay `plan_id` as-is with no trial row.
- Local apply: `bun x drizzle-kit migrate` → 29 journal entries applied; verified tables and
  column exist.
- Order: 0027 then 0028 (journal order). Rollback: drop the two new tables and the
  `trial_credits` column; no existing data is touched. Deployment prerequisite: run
  `drizzle-kit migrate` before deploying code that reads the new tables/column.

## 13. Trial abuse prevention — PASS

Trial is tied to the account id (PK `trial_entitlements.user_id`) and Better Auth account
creation (unique email + linked OAuth identity); repeated callbacks/concurrent requests
cannot duplicate entitlement or credits. No fingerprinting. **Limitation**: a user with
multiple independent accounts can obtain multiple trials; this is documented and not
claimed as prevented.

## 14. Registration and onboarding changes — PASS

Only the Better Auth `user.create.after` hook was added; sign-up/sign-in pages unchanged; no
extra onboarding, pricing step, payment requirement or fake checkout. Hook failures are
swallowed after logging so registration is never blocked or partially initialised.

## 15. Trial UI changes — PASS

- `src/lib/pricing/entitlement-summary.ts`: `presentEntitlement` (labels "Pro trial",
  "N hari tersisa", "Akses Pro berakhir pada …", "Pro trial telah berakhir.") and
  `formatTrialExpiry` (id-ID date, Asia/Jakarta, no countdown). Trial copy is shown only
  when the trial is the governing source (`trialActive && source === 'trial' &&
  !adminGranted`), so a permanent admin grant or paid package never shows a countdown.
- `getCreditBalanceCore` returns `{ balance, planId, entitlement }`; route loaders
  (`/`, `/chat/$conversationId`, `/settings`) pass it through `WorkspaceShell` → `Sidebar` →
  `CreditWidget`; Settings shows effective plan + trial note + credits.
- Fix from live verification (`f8b620e`): admin-granted accounts no longer show the trial
  countdown when a trial row is concurrently active; the Settings note now joins parts with
  ` · ` instead of a space.
- Verified live (see §19): Indonesian copy is concise, no marketing banners/popups/seconds
  countdown, no paid-subscription wording.

## 16. Payment-independent behavior — PASS

Trial does not import or call Mayar/Midtrans; payment code and prices unchanged; checkout
remains disabled by `PAYMENTS_ENABLED=false`; trial copy never implies auto-renewal or
automatic charge.

## 17. Backend authorization verification — PASS

`getAccountPlanAndCredits` now returns the effective plan; `inference-model.ts`
(`assertModelEntitlement`), single inference, Compare Mode, artifact generation, credit
balance and pricing summaries all resolve through the same resolver. Client-provided plan,
timestamps and balances are ignored. Existing `ERR-022` gate is unchanged.

## 18. Local lifecycle verification results — PASS (deterministic)

`tests/unit/effective-plan.test.ts` (12 tests) and `tests/integration/trial-lifecycle.test.ts`
(20 tests) pass:
- new account trial initialized once, 300 credits once, 168h expiry;
- repeated and concurrent initialization creates one row and one grant;
- later account reads do not restart the trial;
- active trial → Pro; at exact expiry → Free, trial credits locked, permanent 100 intact;
- trial-first deduction preserves permanent credits; post-expiry deduction drops trial
  credits; insufficient after expiry → 402;
- refunds within window return to trial bucket; post-expiry refund not spendable;
- paid plan survives trial expiry; Ultra preserved;
- admin grant idempotent, survives expiry, does not create a trial, never changes credits
  or role, rejects unknown target, requires admin, revoke returns to own entitlement;
- existing accounts get no retroactive trial.

Also ran a local end-to-end check through `initializeTrialForNewAccount` +
`resolveAccountEntitlement` on a throwaway local user: `created: true`, replay
`created: false`, plan `pro` (source `trial`, credits 400, trialCredits 300), and after an
injected +8 day clock → `free` (source `free`, trialExpired true, credits 100). This is
**deterministic verification, not seven-day elapsed time**.

## 19. Actual UI verification results — PASS (bounded live run, local only)

Environment: local app `http://localhost:3000`, Chrome DevTools MCP on the owner's
authenticated browser profile. Screenshots saved under `.tmp-t1-ui/` (not committed).
No production data or production clocks touched. Inference budget used: 2 of 4.

Setup for the non-owner identities: a throwaway local user row was inserted with the same
shape Better Auth's `createUser` writes, then `initializeTrialForNewAccount` was called (the
same server path as the `user.create.after` hook). **Label: deterministic/DB-seeded, not a
real Google OAuth registration.** A real session cookie was minted with Better Auth's
`makeSignature` (same helper as `tests/e2e/compare.spec.ts`) and injected through an
isolated browser context (`extraHttpHeaders: Cookie`). The Free test user was seeded with
`plan_id = 'free'` and no trial; the real `cubegaming186@gmail.com` account was not modified.

| Check | Result | Evidence |
| --- | --- | --- |
| Owner surfaces: plan label, spendable credits, no trial countdown | PASS | Settings: `Pro (1097 Kredit)`, no entitlement note. Sidebar widget: `Paket Pro`, `1097 kredit`, no trial line. Indonesian, concise. |
| Trial account: sidebar label + days | PASS | Seeded trial user (`t1-ui-trial-user@local.test`): widget `Paket Pro · Pro trial`, `385 kredit`, `7 hari tersisa`; sidebar footer badge `Pro`. |
| Trial account: settings expiry date | PASS | Settings: `Pro · Pro trial (385 Kredit)` and `7 hari tersisa · Akses Pro berakhir pada 3 Januari.` |
| Trial account: initial credits | PASS | Immediately after seeding: `400` (100 registration + 300 trial). |
| Trial account: premium model selectable | PASS | Model selector listed `GPT 6 Luna — Aktif — Premium` enabled; no "Model premium memerlukan…" lock after selection. |
| Trial account: actual GPT 6 Luna request | PASS | One request ("Balas satu kata: halo") returned `halo`; credits `400 → 385` (15 deducted, trial bucket consumed first). |
| Trial account: admin grant → no countdown | PASS (after `f8b620e`) | After granting Pro: widget `Paket Pro`, `385 kredit`, no `hari tersisa`. Before the fix it still showed the trial countdown; fixed and re-verified. |
| Trial expiry simulation | PASS (unit only) | `tests/integration/trial-lifecycle.test.ts` with injected clock (8 days ahead): plan `free`, source `free`, `trialExpired: true`, credits `100`. **Live app DB was not altered to fake expiry.** |
| Free account: premium selector blocked | PASS | Seeded free user (`t1-ui-free-user@local.test`): `GPT 6 Luna — Aktif — Premium` `disabled` with description `Model premium memerlukan paket Pro atau Ultra`; `DeepSeek V4.1 Flash` enabled. |
| Free account: direct premium request | PASS | `sendMessageCore` with the free user's real session cookie and `modelId: 'cx/gpt-6-luna'` threw `ZonaApiError` `{ status: 403, code: 'ERR-022' }`. No inference performed. |
| Free account: Free model works | PASS | One DeepSeek V4.1 Flash request returned a reply; credits `100 → 94` (6 deducted). |
| Admin grant UI: dialog target + exact email | PASS | `/admin/users` row menu → "Beri Pro permanen" opened dialog showing `T1 UI Trial` / `t1-ui-trial-user@local.test` and `Paket efektif saat ini: pro · belum ada hibah Pro`. Submitting `wrong@example.com` was rejected with `Ketik ulang email target persis untuk konfirmasi.`; exact email succeeded with notice `Pro permanen diberikan ke t1-ui-trial-user@local.test. Kredit tidak diubah.` |
| Admin grant UI: idempotent repeat | PASS | Second grant showed `Paket efektif saat ini: pro · hibah Pro aktif`; confirm returned `Pro permanen sudah aktif untuk t1-ui-trial-user@local.test; tidak ada perubahan.` DB: exactly 1 `admin_entitlement_grants` row. |
| Admin revoke UI | PASS | "Cabut hibah Pro" confirm → `Hibah Pro dicabut dari t1-ui-trial-user@local.test. Paket efektif: pro.` (falls back to the still-active trial). Test user's UI returned to `Paket Pro · Pro trial`, `7 hari tersisa`. DB: 1 grant row with `revoked_at` set; audit rows `entitlement.grant`, `entitlement.revoke`. |
| Responsive 390 | PASS | Trial sidebar/widget and settings at 390: `scrollWidth === innerWidth` (390); settings note wraps cleanly; sidebar drawer widget fully visible. |
| Responsive 768 | PASS | Settings at 768: `scrollWidth 753 <= 768`, note `7 hari tersisa · Akses Pro berakhir pada 3 Januari.`. |
| Admin dialog responsive | PASS | 390: modal box `left 0, right 390, width 390`, `scrollWidth 390` (no overflow); 768: `width 448`, centered (`left 160, right 608`), `scrollWidth 768`. |
| Light / dark mode | N/A (light-only) | App declares `color-scheme: light` and the DESIGN.md warm-paper canvas; emulating `prefers-color-scheme: dark` leaves `body` background `rgb(246,245,244)` and `colorScheme: light`. No dark theme exists to verify. |

Cleanup: both seeded test users, their sessions, and their audit rows were deleted after
verification; the four existing local accounts were left unchanged. The owner's credits
changed during the run (1097 → 1061) from the owner's own concurrent browser activity, not
from the admin grant (the grant does not touch credits).

## 20. Security findings — PASS

- Admin operations require `requireAdminSession`; no public endpoint.
- Target resolution is exact-unique and fails closed on 0/multiple matches.
- Trial/admin state is server-authoritative with an injectable clock that defaults to real
  time; client cannot extend the trial.
- No `as any`/`as never`; strict TS compiles clean for the files in scope.

## 21. Modified files

- Schema/migrations: `src/lib/db/schema.ts`, `src/lib/db/migrations/0027_yummy_nightcrawler.sql`,
  `src/lib/db/migrations/0028_silky_nextwave.sql`, `src/lib/db/migrations/meta/*`
- Pricing: `src/lib/pricing/plans.ts`, `src/lib/pricing/effective-plan.ts`,
  `src/lib/pricing/clock.ts`, `src/lib/pricing/entitlement-summary.ts`
- Server: `src/server/core/entitlement.ts`, `src/server/core/trial.ts`,
  `src/server/core/admin-entitlement.ts`, `src/server/core/credits.ts`,
  `src/server/core/payments.ts`, `src/server/functions/admin-entitlement.ts`,
  `src/lib/ai/credits.ts`, `src/lib/auth/auth.ts`, `src/lib/db/entitlement-cli.ts`
- Admin/UI: `src/routes/admin/users.tsx`, `src/lib/admin/audit-activity.ts`,
  `src/components/layout/CreditWidget.tsx`, `src/components/layout/Sidebar.tsx`,
  `src/components/layout/WorkspaceShell.tsx`, `src/routes/index.tsx`,
  `src/routes/chat/$conversationId.tsx`, `src/routes/settings.tsx`
- Tests: `tests/unit/effective-plan.test.ts`, `tests/integration/trial-lifecycle.test.ts`,
  `tests/unit/admin-users-view.test.tsx`, `tests/integration/admin-routes.test.ts`

## 22. Validation commands and results

- `bun x tsc --noEmit` → 0 errors (files in scope; other workers' files also clean at time
  of run).
- `bun x biome check` on my files → clean. Full `bun x biome check ./src` shows pre-existing
  issues in files owned by other workers (`src/styles/app.css`, `src/components/chat/ModelSelector.tsx`).
- `bun x vitest run tests/unit/effective-plan.test.ts tests/integration/trial-lifecycle.test.ts tests/unit/entitlement.test.ts tests/unit/credits-compare.test.ts tests/integration/payment-settlement.test.ts` → pass.
- `tests/integration/payments-core.test.ts` → 3 failures (`createPaymentCore`) caused by
  `PAYMENTS_ENABLED=false` in local `.env` (`Pembelian kredit sedang tidak tersedia.`),
  pre-existing environment dependency, unrelated to T1 changes.
- UI tests: `settings-page`, `sidebar`, `workspace-shell`, `admin-credits`, `admin-users-view`,
  `admin-routes` → pass.

## 23. Atomic commit hashes

- `dd21eab` feat(entitlement): add trial and admin grant schema with pure plan resolver
- `8e5f860` feat(entitlement): resolve trial, admin grants and trial-first credit accounting
- `8aa071c` test(entitlement): cover trial lifecycle, expiry and admin grant deterministically
- `3d37f68` refactor(entitlement): resolve effective plan in payment and pricing summaries
- `4860a1b` feat(ui): surface trial status and effective plan in account surfaces
- `d6c0700` feat(admin): add browser grant and revoke for permanent Pro with audit
- `36016b2` test(admin): mock entitlement server functions in admin route suite
- `f8b620e` fix(entitlement): suppress trial countdown for admin-granted Pro and join trial notes

## 24. Production migration prerequisites

1. Back up the production database (or take a snapshot via Altare).
2. Run `bun x drizzle-kit migrate` against production (applies 0027 + 0028, additive).
3. Deploy the code that reads `trial_entitlements`, `admin_entitlement_grants`,
   `users.trial_credits`.
4. No cron/worker required.

## 25. Production account grant instructions (V1 — do NOT run now)

- Browser (preferred, no shell needed): sign in as an admin, open `/admin/users`, search
  the exact target email `alghifarighazy508@gmail.com`, open the row menu, choose
  **"Beri Pro permanen"**, confirm the target and retype the exact email.
- Server function name: `grantAdminProFn` (core `grantAdminProCore`), target by
  `{ targetEmail }` or `{ targetUserId }`.
- Verify exact unique match first (0 → 404, >1 → 409). Revoke via **"Cabut hibah Pro"**
  (`revokeAdminProFn`).
- Local CLI equivalent: `bun src/lib/db/entitlement-cli.ts grant <email>`.

## 26. Remaining limitations

- Seven-day real elapsed-time production expiry not observed (deterministic clock only).
- Dark mode is not implemented in the app (light-only by DESIGN.md), so only light mode was verified.
- Registration was verified via the server-side hook path on a seeded user, not a real Google OAuth callback (OAuth cannot be completed by automation).
- `tests/integration/payments-core.test.ts` `createPaymentCore` tests need
  `PAYMENTS_ENABLED=true` in the local environment; not a T1 regression.
- Multi-account trial abuse is not prevented (documented).
- Trial credits ledger rows record `type: 'trial_grant'`; per-bucket usage breakdown is not
  stored on `usage` rows (balance and `trial_credits` remain correct).
