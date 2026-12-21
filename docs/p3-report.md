# P3 - Mayar Payment Gateway Integration Report

**Date**: 2026-12-22
**Branch**: `feat/p3-mayar-payments`
**Decision**: IMPLEMENTATION COMPLETE - SANDBOX VERIFICATION PENDING

## A. Implementation status

| Item | Status |
| --- | --- |
| Mayar API integration (V2, Bearer auth, timeout, error normalization) | Implemented |
| Checkout creation (`POST /hl/v2/payments/create`) | Implemented |
| Transaction persistence (provider identity, checkout, expiry, fulfillment) | Implemented |
| Webhook implementation (`POST /api/payments/mayar/webhook`) | Implemented |
| Payment verification (`GET /transactions/{id}`, `GET /payments/{id}`) | Implemented |
| Credit fulfillment (atomic, exactly once) | Implemented |
| Premium entitlement fulfillment (monotonic, never downgrades) | Implemented |
| Pricing CTA integration (hosted redirect, disabled state preserved) | Implemented |
| Payment result experience (`/payment/{orderId}`) | Implemented |
| Transaction history (user) and admin visibility (`/admin/payments`) | Implemented |

Real sandbox checkout, payment and webhook delivery are **not** verified: they
require credentials, which P3 does not request.

## B. Official documentation references

Sources (read 2026-12-21, listed in `docs/mayar-integration.md`):
`docs.mayar.id` V2 introduction, migration-from-V1, payment request create and
detail, transaction detail, webhook, register URL hook, rate limit, status code.

Verified contracts:

- Base URLs: sandbox `https://api.mayar.io/hl/v2`, production
  `https://api.mayar.id/hl/v2`; auth `Authorization: Bearer <API key>`.
- `POST /payments/create` → `data.{id, transactionId, link, redirectUrl}`;
  `amount` required, `name/email/mobile/description/redirectUrl/expiredAt/extraData`
  optional.
- `GET /payments/{id}` → `data.status` (`unpaid | paid | closed`), `amount`.
- `GET /transactions/{id}` → `data.status` (`created | unpaid | paid | expired`),
  `amount`, `extraData`, `paymentMethod`, timestamps.
- Webhook: plain `POST application/json`, events include `payment.received`,
  payload carries `data.transactionId` in delivery examples (the field table
  documents `data.id` as the webhook id, so the handler tolerates both); no
  signature documented.
- Rate limit 50 requests/minute per API key, `429` + `Retry-After`.

## C. Environment configuration

| Variable | Purpose | Owner provides |
| --- | --- | --- |
| `PAYMENTS_ENABLED` | Master purchase switch (existing) | Value in P4 |
| `MAYAR_ENABLED` | Enables Mayar checkout (default `false`) | Value in P4 |
| `MAYAR_ENVIRONMENT` | `sandbox` or `production` (default `sandbox`) | Value in P4 |
| `MAYAR_API_KEY` | Headless API key, Read & Write | Secret in P4 |
| `MAYAR_API_BASE_URL` | Optional HTTPS override | Only if proxying |
| `APP_URL` | Existing origin for the return URL | Already configured |

No `MAYAR_WEBHOOK_SECRET` exists because Mayar documents no webhook signature.
Validation: enabling Mayar requires the API key; enabling payments requires a
configured provider (Mayar or Midtrans); a non-HTTPS API base URL is rejected.
ZonaLLM starts with all Mayar variables absent.

## D. Security and data integrity

- **Client manipulation**: only `planId` and `billingPeriod` are accepted;
  price, credits, currency and entitlement are resolved server-side from
  `plans.ts`. The payment row stores an immutable snapshot.
- **Authorization**: checkout, status and result reads require a session and
  are owner-scoped (404 for other accounts). Admin listing requires
  `requireAdminSession`.
- **Forged notifications**: the unsigned webhook is only a trigger. Credits are
  granted only after an authenticated API verification whose amount equals the
  stored amount and whose `extraData.orderId` matches when present.
- **Replay/concurrency/duplicates**: settlement is a guarded
  `creating|pending → paid` update inside one transaction; duplicates return
  `null` and grant nothing. A unique partial index on
  `(provider, provider_transaction_id)` blocks duplicate provider identities.
- **Cross-account association**: webhook lookup is by the stored provider
  transaction id; the row's owner never comes from the payload.
- **Redirect URLs**: only HTTPS checkout links are accepted.
- **Credentials/logging**: no secrets in responses or logs; failures log event
  names only; raw webhook payloads are never logged.
- **No downgrade**: Ultra buying Pro stays Ultra (existing monotonic CASE,
  covered by tests).
- **Refunds/chargebacks**: not implemented; Mayar refund handling and a
  balance-deduction policy would need owner approval before any change.

## E. Implementation details

Migration `0023_mayar_payment_lifecycle.sql` (additive only): `payments` gains
`provider` (default `midtrans`), `provider_payment_id`,
`provider_transaction_id`, `checkout_url`, `expires_at`, `fulfilled_at`,
`provider_event_id`, an index on `provider_payment_id`, and the partial unique
index `payments_provider_transaction_unique`. Existing rows and data are
preserved.

Key files:

- `src/lib/mayar/{config,schemas,status,client}.ts` - V2 client.
- `src/lib/payments/status.ts` - shared normalized states.
- `src/server/core/payment-settlement.ts` - atomic grant primitive.
- `src/server/core/payment-mayar.ts` - verification + webhook processing.
- `src/server/core/payments.ts` - checkout dispatch, status, result, history.
- `src/routes/api/payments/mayar/webhook.ts` - public webhook route.
- `src/routes/payment/$orderId.tsx` - owner-scoped result page.
- `src/routes/admin/payments.tsx` + `src/server/core/admin-payments.ts`.
- `src/components/pricing/PricingSection.tsx` - hosted redirect + errors.

Architectural decisions:

- API V2 payment requests (not invoices: no mobile number required,
  `redirectUrl` and `extraData` documented).
- Webhook treated as untrusted trigger (no documented signature).
- Extend the existing payment service/ledger; legacy Midtrans settlement kept
  for existing rows.
- Reuse an unexpired pending checkout to prevent duplicate provider links.

Validation:

- `bun x tsc --noEmit`: clean.
- `bun x biome check ./src`: no errors; the 4 pre-existing
  `noImportantStyles` warnings in `src/styles/app.css` remain.
- `bun run build`: production build succeeds.
- Production server started with the local env and Mayar disabled:
  `GET /healthz` → `{"status":"ok"}`.
- New focused suites after the review fix pass: `mayar-client` 26,
  `payment-mayar` 34, `payment-settlement` 6, `admin-payments` 4, `env` 36,
  plus extended `payments-schema` and `payments-core` (history fixture).
- Review fix pass: tolerant webhook parsing with dual identity lookup (the
  documented payload's boolean `data.status` no longer rejects the event), one
  provider read per verification to stay inside Mayar's shared 50 req/min
  quota, `Retry-After` surfaced on 429, empty Mayar env values treated as
  absent, and regression guards for concurrent settlement and non-HTTPS
  checkout links.
- Full suite: unstable on this shared machine under load (runs showed 9 to 19
  failures). Every failure outside the known baseline was a 5000/30000 ms
  timeout in untouched domains (artifact, compare, files, admin views,
  composer) that passed in earlier runs; the only assertion failure was a
  cascade inside a file whose earlier tests had timed out. Baseline failures
  are unchanged: `payments-core` 3 (need `PAYMENTS_ENABLED=true` and provider
  keys), `auth-pages` 2 (copy), `extract` 1, `p3-cutover` 1 (model-catalog
  test, fails in isolation on the untouched code path).

Atomic commits (oldest first):

- `9f93e65` feat(payments): add Mayar environment configuration
- `45f2bbe` feat(payments): add Mayar API client with verified V2 contracts
- `4147295` feat(payments): persist provider identity, checkout and fulfillment state
- `3eabb1a` feat(payments): verify Mayar payments before atomic fulfillment
- `7dc18da` feat(payments): create Mayar hosted checkout from canonical packages
- `c0f86ad` feat(payments): process Mayar webhooks and show payment results
- `ecffe2d` feat(admin): expose payment history and provider status
- `dc55811` feat(pricing): surface checkout errors from the payment provider
- `c9ca9b2` test(security): exempt provider payment primitives from request-boundary audit
- `fe02698` docs: add P3 Mayar integration report and owner setup guide
- `c4cb6a5` fix(payments): harden Mayar webhook parsing and provider quota handling (also carries the final report edits)

## F. P4 handoff

1. **Prepare sandbox credentials**: create/login at https://web.mayar.io,
   create a Read & Write key at https://web.mayar.io/api-keys, enable payment
   channels.
2. **Populate local env**: `PAYMENTS_ENABLED=true`, `MAYAR_ENABLED=true`,
   `MAYAR_ENVIRONMENT=sandbox`, `MAYAR_API_KEY=<sandbox key>`; leave
   `MAYAR_API_BASE_URL` empty.
3. **Sandbox webhook**: either skip it (status polling verifies payments) or
   expose the local port through a temporary tunnel and register
   `https://<tunnel>/api/payments/mayar/webhook` in Integration → Webhook.
   Do not touch the production tunnel.
4. **Start local**: `bun run dev` (app runs even before these values are set).
5. **First checkout**: sign in, open `/pricing`, buy Pro standard, pay on the
   sandbox page.
6. **Verify fulfillment**: the return page shows paid, package, credited
   amount, balance and active package; `payments` has `paid` +
   `settled_at`/`fulfilled_at`; exactly one purchase ledger row; reload grants
   nothing more.
7. **Altare production**: set the production key from
   https://web.mayar.id/api-keys, `MAYAR_ENVIRONMENT=production`,
   `PAYMENTS_ENABLED=true`, `MAYAR_ENABLED=true`, `APP_URL=https://zonallm.my.id`;
   register `https://zonallm.my.id/api/payments/mayar/webhook`; deploy through
   the normal release process. Nginx needs no change.

## G. Remaining limitations

- **Implemented and verified without credentials**: code paths, env behavior,
  persistence, migrations, state transitions, idempotent settlement,
  entitlement monotonicity, disabled-pricing behavior, typecheck, lint, build,
  startup.
- **Verified through isolated fixtures**: Mayar HTTP contracts, webhook
  processing and result flow (mocked provider responses confined to tests).
- **Pending real Mayar sandbox verification**: live checkout creation, a real
  sandbox payment, real webhook delivery, and a real status verification.
- **Pending production deployment**: Altare env, production webhook
  registration and first real purchase.
- **Blockers**: none for implementation; sandbox verification needs credentials
  in P4.
- Visual browser QA is the owner's (no automated browser QA in P3).

Final decision: **IMPLEMENTATION COMPLETE - SANDBOX VERIFICATION PENDING**.
P4 is not started.
