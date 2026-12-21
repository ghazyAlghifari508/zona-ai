# Mayar Payment Integration

Mayar (https://mayar.id) is the hosted checkout provider for ZonaLLM credit
purchases. This document covers the implemented architecture, the environment
contract, and the owner-side setup that happens in P4.

Official documentation used (read 2026-12-21):

- Introduction / auth / base URLs: https://docs.mayar.id/api-reference-v2/introduction
- V1 → V2 migration: https://docs.mayar.id/api-reference-v2/migration-from-v1
- Create payment request: https://docs.mayar.id/api-reference-v2/reqpayment/create
- Payment request detail: https://docs.mayar.id/api-reference-v2/reqpayment/detail
- Transaction detail: https://docs.mayar.id/api-reference-v2/transaction/detail
- Webhook: https://docs.mayar.id/integration/webhook
- Register webhook URL: https://docs.mayar.id/api-reference-v2/webhook/registerurlhook
- Rate limit: https://docs.mayar.id/api-reference-v2/rate-limit
- Status codes: https://docs.mayar.id/api-reference-v2/statuscode

## Architecture

Checkout uses the Headless API **V2** (V1 is deprecated on 1 October 2026):

```
POST /hl/v2/payments/create   hosted payment request (checkout link)
GET  /hl/v2/payments/{id}     payment request status (unpaid | paid | closed)
GET  /hl/v2/transactions/{id} transaction status (created | unpaid | paid | expired)
```

The invoice endpoint (`POST /hl/v2/invoices/create`) is not used because it
requires the customer's mobile number, which ZonaLLM does not collect. The
payment request accepts `redirectUrl` and `extraData`; the migration guide
calls `amount` its only required field, and ZonaLLM also sends `name` as the
payment title.

Flow:

1. An authenticated user picks Pro/Ultra and a credit pack on `/pricing`.
2. `createPaymentCore` validates the canonical package and resolves the price
   and credit allocation server-side (`src/lib/pricing/plans.ts`). Client
   prices are never accepted.
3. A `payments` row is inserted with an immutable purchase snapshot
   (`plan_id`, `billing_period`, `amount_idr`, `credits_granted`) and
   `provider = 'mayar'`.
4. `POST /hl/v2/payments/create` is called with the server amount, the customer
   name/email, a 30 minute expiry, `redirectUrl = ${APP_URL}/payment/{orderId}`
   and `extraData = { orderId, userId, planId, billingPeriod }`.
5. The response `id`, `transactionId` and hosted `link` are stored on the row
   (`provider_payment_id`, `provider_transaction_id`, `checkout_url`).
   An unexpired pending checkout for the same purchase is reused instead of
   creating a second payable link.
6. The browser is sent to the Mayar checkout page.
7. Payment is confirmed either by the Mayar webhook or by status verification
   from `/payment/{orderId}` and the pricing page.
8. Confirmation always re-reads the transaction from the authenticated Mayar
   API. The webhook payload alone never grants anything.
9. `settlePaymentIfPending` grants credits and raises the package in one
   transaction. The guarded status update (`creating|pending → paid`) makes
   duplicate webhooks, polling and concurrent deliveries grant exactly once.

### Webhook

`POST /api/payments/mayar/webhook` is public (no user session), bounded to
32 KiB and answers:

| Case | Response |
| --- | --- |
| Event other than `payment.received`, unknown transaction, already settled | `200 {"status":"ignored"}` |
| Malformed payload or provider data contradicts the stored amount/identity | `400` |
| Mayar API temporarily unreachable | `503` (Mayar retries) |
| Verified and settled | `200 {"status":"settled"}` |

Mayar documents **no webhook signature or HMAC**. There is therefore no
`MAYAR_WEBHOOK_SECRET`: authenticity comes from verifying the payment with the
authenticated API before granting benefits. The payload only locates the stored
payment; its identity fields are parsed tolerantly (`data.transactionId` and
`data.id` are both tried against the stored provider transaction and payment
request ids) because the official field table documents `data.id` as the
webhook id while delivery examples show a transaction id. This identity
assumption must be confirmed during P4 sandbox verification.

## Environment variables

| Variable | Required | Default | Purpose |
| --- | --- | --- | --- |
| `PAYMENTS_ENABLED` | No | `false` | Master purchase switch for the pricing page. |
| `MAYAR_ENABLED` | No | `false` | Enables new Mayar checkout. Requires `MAYAR_API_KEY`. |
| `MAYAR_ENVIRONMENT` | No | `sandbox` | Selects the documented base URL (`sandbox` → `https://api.mayar.io/hl/v2`, `production` → `https://api.mayar.id/hl/v2`). |
| `MAYAR_API_KEY` | When Mayar is enabled | – | Headless API key (Read & Write) from the Mayar dashboard. Also allows settlement of existing rows while checkout is disabled. |
| `MAYAR_API_BASE_URL` | No | – | HTTPS override of the base URL (proxy/testing). |
| `APP_URL` | Already required | – | Origin used for the checkout return URL. |

No credentials are committed. `MAYAR_WEBHOOK_SECRET` intentionally does not
exist. ZonaLLM starts normally with all Mayar variables absent.

## Owner setup (P4)

### 1. Obtain sandbox credentials

1. Create/login at https://web.mayar.io (the sandbox dashboard).
2. Open https://web.mayar.io/api-keys, create a key with **Read & Write**.
3. Enable the payment channels you want in the sandbox dashboard.
4. Copy the key into `MAYAR_API_KEY`. Never commit it.

### 2. Local environment

```dotenv
PAYMENTS_ENABLED=true
MAYAR_ENABLED=true
MAYAR_ENVIRONMENT=sandbox
MAYAR_API_KEY=<sandbox key>
# MAYAR_API_BASE_URL=          # leave empty for the official sandbox host
```

### 3. Sandbox webhook delivery

Mayar cannot call `localhost`. Two documented options:

- **Status verification only (recommended first):** no webhook. Open
  `/payment/{orderId}` or `/pricing` after paying; the app verifies the
  transaction with the Mayar API and grants credits.
- **Temporary public tunnel:** expose the local port with your usual tool
  (ngrok, cloudflared, …), then register
  `https://<tunnel-host>/api/payments/mayar/webhook` in Mayar
  (Integration → Webhook, or `POST /hl/v2/webhooks/update`). Do not reuse or
  modify the production tunnel. No tunnel is created by this phase.

The consumed event is `payment.received`; other events are ignored safely.

### 4. Start the application

```bash
bun run dev
```

Without Mayar variables the app still starts; paid CTAs stay disabled with the
availability notice.

### 5. First sandbox checkout

Sign in, open `/pricing`, choose Pro (standard pack), press the CTA, and pay on
the Mayar sandbox page.

### 6. Verify fulfillment

- The return page shows `paid`, the purchased package, the credited amount,
  the live balance and active package.
- Database: `payments.status = 'paid'`, `settled_at` and `fulfilled_at` set,
  `provider_transaction_id` present; one `credit_transactions` row with
  `type = 'purchase'`.
- Reloading the return page must not add credits again.

### 7. Production (Altare)

| Variable | Value |
| --- | --- |
| `PAYMENTS_ENABLED` | `true` |
| `MAYAR_ENABLED` | `true` |
| `MAYAR_ENVIRONMENT` | `production` |
| `MAYAR_API_KEY` | Key from https://web.mayar.id/api-keys |
| `APP_URL` | `https://zonallm.my.id` |

Register the webhook `https://zonallm.my.id/api/payments/mayar/webhook` in the
production Mayar dashboard. Nginx already forwards `/api/payments/*` to the
ZonaLLM app on the public host, so no proxy change is needed. Deploy only
through the normal release process (not automatically).

### Sandbox → production transition

1. Finish sandbox verification (real payment + webhook).
2. Create the production API key; keep it server-side.
3. Switch `MAYAR_ENVIRONMENT=production` and the key together.
4. Register the production webhook and send a test delivery.
5. Watch `payments` rows and logs during the first real purchase.

## Reconciliation, backup and rollback

### Transaction reconciliation

1. Open `/payment/{orderId}` as the paying account (or `/pricing`): the app
   re-reads the transaction from the authenticated Mayar API and settles it if
   it is paid. This is the supported recovery path when a webhook was not
   delivered.
2. Admin visibility: `/admin/payments` lists provider, status, amount, credits
   and fulfillment timestamps.
3. Read-only SQL check:

   ```sql
   select order_id, provider, status, amount_idr, credits_granted,
          settled_at, fulfilled_at, provider_transaction_id
   from payments order by created_at desc limit 20;

   select user_id, amount, type, balance_after, description
   from credit_transactions where type = 'purchase'
   order by created_at desc limit 20;
   ```

Never edit `payments` or `users.credits` by hand: settlement is guarded and
idempotent, and a manual update breaks the ledger. A pending row whose payment
is confirmed at the provider settles through the normal status check.

### Backup and rollback

- Backups are the scheduled R2 archives described in
  `docs/deployment/altare.md` (PostgreSQL dump plus the 9Router SQLite backup).
  Before a production migration, confirm the latest archive exists and can be
  restored in an isolated recovery environment.
- Keep the previous image digest before redeploying. Roll back the image only
  when the database schema is backward compatible with it.
- Never restore a stale backup over newer payment records, and never delete a
  verified payment row. Already-settled rows can never be granted twice; an
  unsettled paid row is recovered through reconciliation.
- Disable new checkout (`MAYAR_ENABLED=false`) instead of deleting records when
  the provider misbehaves.

## Troubleshooting

| Symptom | Likely cause | Action |
| --- | --- | --- |
| `Pembelian kredit sedang tidak tersedia.` | `PAYMENTS_ENABLED`/`MAYAR_ENABLED` false or key missing | Check the env values; the app still runs. |
| Mayar `401` | Key invalid, or a sandbox key used against the production host | Use the key from the matching dashboard. |
| Mayar `429` | 50 requests/min per key, or a duplicate create within a minute | Wait a minute; do not hammer checkout. |
| `400 redirectUrl is not supported...` | Mayar rejected the return URL for this record | Retry; status polling on `/pricing` still verifies payment. |
| Payment paid but credits missing | Webhook not delivered and the return page never opened | Open `/payment/{orderId}` or `/pricing`; the app reconciles. |
| Webhook `503` | Mayar API unreachable from the app | Mayar retries; check connectivity/key. |
| Log `payment.mayar_verification_mismatch` | Amount/order identity mismatch | No credits are granted; investigate before supporting the user. |

## Documented uncertainties

- Mayar exposes no signed webhook; this integration compensates with API
  verification, as required.
- The webhook identity field is not formally documented (the field table says
  `data.id` is the webhook id; delivery examples show a transaction id). The
  handler tries both against stored transaction and payment request ids; real
  delivery must be confirmed with the owner's sandbox credentials.
- Mayar payloads carry no currency field. IDR is implied by the merchant
  account; the integration enforces exact amount equality.
- `POST /hl/v2/payments/simulate` is documented as sandbox-only in the
  migration guide but has no public reference page, so it is not used.
- As of 2026-12-22 the local environment has no Mayar credentials, so real
  sandbox checkout, payment, webhook delivery and production live payments are
  not verified yet. Code-level behavior is covered by the focused test suites.

