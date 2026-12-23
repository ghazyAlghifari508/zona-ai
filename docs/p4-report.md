# P4 - Mayar Sandbox & Production Verification Report

**Date**: 2026-12-22
**Branch**: `main` at `880c4ff`
**Decision**: **PARTIAL** - local verification complete; real sandbox and live
payment verification require owner credentials and manual browser steps.

Classifications: **VERIFIED**, **FAILED**, **NOT VERIFIED**.

## 1. Previous phase verification

Reports reviewed: `docs/p1-report.md`, `docs/p2-report.md`, `docs/p3-report.md`;
implementation cross-checked in `src/lib/mayar/*`, `src/lib/pricing/plans.ts`,
`src/server/core/payment-settlement.ts`, `src/server/core/payment-mayar.ts`,
`src/server/core/payments.ts`, `src/routes/api/payments/mayar/webhook.ts`,
`src/lib/env.server.ts` and migration `0023_mayar_payment_lifecycle.sql`.

| Report | Decision | Reviewed state |
| --- | --- | --- |
| P1 - Model Integration & Evaluation | PARTIAL | SubQ blocked by an upstream provider balance; three models integrated, Laguna unpublished. |
| P2 - Pricing Redesign & Entitlement | PASS | Canonical packages, `users.plan_id`, monotonic entitlement, premium enforcement. |
| P3 - Mayar Payment Integration | IMPLEMENTATION COMPLETE - SANDBOX VERIFICATION PENDING | Mayar V2 client, persisted lifecycle, webhook trigger, atomic settlement. |

The inspected code matches the reports: canonical prices are resolved
server-side, settlement is a guarded `creating|pending -> paid` update, and the
webhook only triggers an authenticated provider read. No redesign was needed.

## 2. Owner configuration checkpoint (Indonesian)

**Status: PAUSE - kredensial Mayar belum ada di `.env` lokal.**
Pemilik memilih menunda konfigurasi pada 2026-12-22; verifikasi sandbox
dilanjutkan saat kredensial tersedia.

Variabel yang sudah diimplementasikan di P3 (`src/lib/env.server.ts`):

| Variabel | Wajib | Default | Nilai yang harus diisi pemilik |
| --- | --- | --- | --- |
| `PAYMENTS_ENABLED` | Tidak | `false` | `true` untuk mengaktifkan pembelian |
| `MAYAR_ENABLED` | Tidak | `false` | `true` untuk checkout Mayar |
| `MAYAR_ENVIRONMENT` | Tidak | `sandbox` | `sandbox` lokal, `production` di Altare |
| `MAYAR_API_KEY` | Ya, jika Mayar aktif | - | Key sandbox (lokal) / key produksi (Altare) |
| `MAYAR_API_BASE_URL` | Tidak | - | Kosongkan (hanya untuk proxy) |
| `APP_URL` | Sudah ada | - | Sudah terisi; dipakai sebagai return URL checkout |

Langkah untuk pemilik:

1. **Akun sandbox**: buka https://web.mayar.io - dokumentasi resmi Mayar
   menyatakan dashboard ini dipakai untuk testing
   (https://docs.mayar.id/integration/webhook).
2. **API key**: di dashboard sandbox, buka halaman API key
   (https://web.mayar.io/api-keys menurut verifikasi P3), buat key dengan akses
   **Read & Write**, lalu salin.
3. **Kanal pembayaran**: aktifkan metode pembayaran sandbox yang ingin diuji di
   dashboard.
4. **Isi `.env` lokal** (jangan `.env.example`, jangan di-commit):

   ```dotenv
   PAYMENTS_ENABLED=true
   MAYAR_ENABLED=true
   MAYAR_ENVIRONMENT=sandbox
   MAYAR_API_KEY=<key sandbox>
   ```

5. **Port**: `APP_URL` dan `BETTER_AUTH_URL` saat ini `http://localhost:3000`,
   tetapi port 3000 sedang dipakai proses Vite proyek lain (`specenter`), sehingga
   aplikasi ini berjalan di `3001`. Sebelum checkout, hentikan proses di port 3000
   agar aplikasi kembali ke 3000 (sesuai `.env`), atau sesuaikan `APP_URL` ke port
   yang benar-benar dipakai.
6. **Webhook (opsional)**: tanpa tunnel, pembayaran tetap diverifikasi otomatis
   saat membuka `/payment/{orderId}` atau `/pricing`. Jika ingin menguji webhook,
   buat tunnel sementara hanya untuk port lokal (mis. cloudflared/ngrok), lalu
   daftarkan `https://<tunnel>/api/payments/mayar/webhook` di **Integration ->
   Webhook** dashboard Mayar (field "URL Webhook"). Jangan mengubah tunnel
   produksi `router.zonallm.my.id`; buat tunnel baru khusus.
7. **Jalankan**: `bun run dev`, buka `/pricing`, masuk, pilih Pro paket standar,
   lalu bayar di halaman sandbox Mayar (interaksi browser dilakukan pemilik).
8. **Konfirmasi**: kembali ke halaman hasil pembayaran; saldo harus bertambah
   tepat 2.000 dan paket Pro aktif.

Jangan pernah menempelkan API key, password, OTP, atau cookie ke percakapan.
Cukup isi `.env` dan beri tahu bahwa konfigurasi sudah selesai; kelengkapan akan
diperiksa tanpa menampilkan nilai rahasia.

## 3. Local environment preparation

| Check | Result | Classification |
| --- | --- | --- |
| Mayar sandbox mode enabled | `MAYAR_*` variables absent from `.env`; defaults (`sandbox`, disabled) apply | NOT VERIFIED (owner action) |
| Production credentials not used locally | No Mayar credentials at all locally; nothing from production is present | VERIFIED |
| Local PostgreSQL connectivity | `zona_ai` reachable; 3 users; 0 payments | VERIFIED |
| Drizzle migrations | 24 of 24 journal entries applied at the time, including `0023_mayar_payment_lifecycle` (a later follow-up added `0024_enable_nemotron_models`, see section 17) | VERIFIED |
| Development server | Runs (port 3001 because 3000 is occupied by another project) | VERIFIED |
| Pricing page availability | `GET /pricing` 200; canonical `Rp49.000` / `Rp149.000`; 12x switch rendered | VERIFIED |
| Canonical package definitions | `plans.ts` matches the P2 table (Pro 49.000/2.000, Ultra 149.000/10.000, 12x 470.000/24.000 and 1.430.000/120.000) | VERIFIED |
| Isolation from production accounts | Local database and local env only; no production credentials | VERIFIED |

No database was reset or recreated, and no production data was touched.

## 4. Local webhook configuration

- Documented mechanism: Mayar cannot call `localhost`. The supported options
  are (a) status reconciliation without a webhook, or (b) a temporary public
  tunnel registered in **Integration -> Webhook**, as documented on
  https://docs.mayar.id/integration/webhook.
- No tunnel was created: it requires owner approval and the production tunnel
  must stay untouched.
- The local endpoint plumbing was verified against the running dev server:
  malformed payload -> `400`; non-payment event -> `200 {"status":"ignored"}`;
  unknown transaction -> `200 {"status":"ignored"}`.
- Authenticated transaction verification remains mandatory before any grant;
  the webhook alone never grants benefits.

Webhook delivery from Mayar: **NOT VERIFIED** (no credentials, no tunnel).
Status reconciliation is the fallback and is implemented.

## 5. Real Mayar sandbox checkout

**NOT VERIFIED** for every step: no sandbox credentials exist, and the checkout
and payment simulation require the owner's browser session.

| Step | Status |
| --- | --- |
| Select package on the pricing page | NOT VERIFIED with a live checkout |
| Backend package validation | VERIFIED by tests (`payments-core`, `payments-schema`) |
| Pending transaction creation | VERIFIED by tests; no real row yet |
| Mayar checkout creation | NOT VERIFIED (would need the API key) |
| Checkout amount equals canonical price | VERIFIED in code (`resolvePurchase`); provider-side NOT VERIFIED |
| Sandbox payment simulation | NOT VERIFIED (owner browser) |
| Provider payment confirmation | NOT VERIFIED |
| Webhook delivery / reconciliation | Webhook NOT VERIFIED; reconciliation implemented |
| Credit fulfillment | NOT VERIFIED against the provider; fixture suites pass |
| Premium entitlement fulfillment | NOT VERIFIED against the provider; fixture suites pass |
| Payment result page | NOT VERIFIED in a browser with a real payment |
| Transaction history | NOT VERIFIED in a browser with a real payment |

No real-money transaction was initiated.

## 6. Credit and entitlement verification

| Scenario | Status |
| --- | --- |
| Free account: registration credits, standard inference, premium denial, no credit consumption on denial | VERIFIED by existing integration tests (`chat`, `compare`, `entitlement`); not re-run in full |
| Pro purchase: exactly 2.000 credits, Pro entitlement, premium access, existing credits preserved | Credits/entitlement VERIFIED by `payment-settlement` tests; real payment NOT VERIFIED |
| Ultra purchase: exactly 10.000 credits, Ultra entitlement, premium access | Same as above |
| Repeat purchase: no downgrade (Ultra buying Pro stays Ultra) | VERIFIED by `payment-settlement` tests |
| 12x option grants canonical credits (24.000 / 120.000) | VERIFIED by `entitlement` unit tests |
| Insufficient credits denied; entitlement preserved when balance is exhausted | VERIFIED by existing tests (P2); not re-run in full |
| Normal chat, Compare Mode, regeneration entry points | Covered by P2 tests; not re-run in full |

## 7. Payment security and reliability

Evidence: `payment-mayar` (34), `payment-settlement` (6), `payments-core`,
`payments-schema`, `security` (11), `env` (36) - all with mocked provider
responses confined to tests.

| Check | Status |
| --- | --- |
| Duplicate notifications grant no duplicate credits | VERIFIED (guarded settlement returns `null`) |
| Repeated status checks grant no duplicate credits | VERIFIED |
| Concurrent fulfillment is idempotent | VERIFIED (single guarded transaction) |
| Browser refresh repeats nothing | VERIFIED by design and settlement tests |
| Pending payments grant nothing | VERIFIED |
| Failed/expired payments grant nothing | VERIFIED |
| Unverified notifications grant nothing | VERIFIED (authenticated provider read required) |
| Incorrect amounts rejected | VERIFIED (`ERR-021` on amount mismatch) |
| Unauthorized transaction access rejected | VERIFIED (owner-scoped, 404 for others) |
| Client-supplied price/credits untrusted | VERIFIED (server resolves from `plans.ts`) |
| Confirmation survives restarts | VERIFIED structurally (PostgreSQL persistence); not exercised with a real payment |
| No credentials in responses or logs | VERIFIED by review and tests |

No destructive testing was performed against production.

## 8. Local verification gate

| Gate item | Status |
| --- | --- |
| Actual Mayar sandbox checkout / payment confirmation | NOT VERIFIED |
| Purchased credits / premium entitlements (real provider) | NOT VERIFIED |
| Duplicate fulfillment prevented | VERIFIED (tests) |
| Pricing and result pages reflect account state | Code/tests VERIFIED; browser NOT VERIFIED |
| Transaction records persisted correctly | Tests VERIFIED; real provider NOT VERIFIED |
| Existing chat functionality operational | Application starts and serves `/pricing`, `/healthz`; full inference not exercised |
| Required migrations valid | VERIFIED (24/24 applied locally) |
| Typecheck | VERIFIED - `bun x tsc --noEmit` clean |
| Lint | VERIFIED - `bun x biome check ./src` exit 0 (pre-existing `app.css` warnings only) |
| Build | VERIFIED - `bun run build` succeeds (client, SSR, Nitro/bun, extract worker) |

No concrete defect was found, so no application code was changed. The gate is
not fully green: it is blocked on owner credentials for the real sandbox flow.

## 9. Production deployment preparation

Reviewed `docs/deployment/altare.md` and `.github/workflows/ci.yml` (verify job:
typecheck, lint, focused tests, build; image job: linux/amd64 build, size limit,
combined-container smoke test, GHCR publish by immutable `sha-<commit>` tag with
the digest in the job summary).

| Item | Status |
| --- | --- |
| Currently deployed image digest | VERIFIED before the deployment through `altr docker info`: `sha256:ba318a36...` (tag `sha-5fa06e3...`) |
| Production health and readiness | VERIFIED - `https://zonallm.my.id/healthz` and `/readyz` return `{"status":"ok"}` |
| Production backup created and verified | NOT VERIFIED - the scheduled R2 backup is enabled, but the archive could not be inspected from this session |
| Migration compatibility review | `0022`-`0024` are additive (columns, defaults, indexes, guarded catalog rows); backward compatible. Applied during the deployment |
| Updated combined Docker image built | VERIFIED - CI run `50886848758`, unpacked size 362.334.833 bytes |
| Existing CI verification | VERIFIED - GitHub Actions verify and image jobs passed |
| Image published through GHCR | VERIFIED - tag `sha-a70da21...`, digest `sha256:0dfc422...` |
| Immutable deployment candidate digest | VERIFIED - `sha256:0dfc422d9d23fe6297db5f825066c705ae1f164e2f317647bacce901db4bd416` |
| Rollback instructions | Prepared (see section 14) |

Nothing was deployed, and no Altare application or infrastructure was added.

## 10. Altare environment configuration

Instructions only; nothing was changed on Altare.

| Variable | Value for production |
| --- | --- |
| `PAYMENTS_ENABLED` | Keep `false` until activation is approved |
| `MAYAR_ENABLED` | `true` only when the production key is set |
| `MAYAR_ENVIRONMENT` | `production` |
| `MAYAR_API_KEY` | Production key from https://web.mayar.id/api-keys |
| `APP_URL` | `https://zonallm.my.id` (already configured) |

Procedure: Altare dashboard -> the existing `zonallm` application ->
**Settings -> Image -> Variables**, add or edit only the Mayar variables, keep
every other variable untouched, then redeploy the verified image digest. Do not
paste secrets into chat, terminal output, or logs. Sandbox checkout was not
enabled publicly on the production hostname; the production pricing page still
shows the disabled-purchase notice.

## 11. Production deployment

**PERFORMED on 2026-12-22** on explicit owner instruction, through the Altare CLI
(`altr`, app `zonallm`):

- Previous digest (rollback target): `sha256:ba318a36f88af52cfe45a0e164d7aa07c0b289f806e0e7d5d84942120e32a514`
  (tag `sha-5fa06e3...`).
- New immutable digest:
  `sha256:0dfc422d9d23fe6297db5f825066c705ae1f164e2f317647bacce901db4bd416`
  (commit `a70da21`, CI run `50886848758`).
- Command: `altr docker set zonallm --image ghcr.io/ghazyalghifari508/zona-ai@sha256:0dfc422...`.
- Result: app reports `zonallm live` on the new digest. `/healthz` and
  `/readyz` return `{"status":"ok"}` (a transient 502 during startup was
  observed, then recovered). `/pricing` renders the new build, and the premium
  showcase lists the Nemotron models, proving that migrations (including
  `0024`) ran against the production database.
- Environment variables were not changed (only the image was switched).
  Cloudflare Access on `router.zonallm.my.id` still answers 302. DNS, Access
  and Tunnel were not modified, and 9Router was not upgraded.
- Not verified after deployment: the backup archive contents, existing
  account balances, and actual Nemotron inference (needs a signed-in browser
  test and the NVIDIA provider in the production 9Router).
- Second deployment the same day: digest
  `sha256:ea09656b2137b5c28951cdeb3c29db97b31526d048b5e457ccf19d53a8b22071`
  (commit `8d57098`: shortened Nemotron display names via `0025`, official
  NVIDIA green logo). Rollback target: the `a70da21` digest above. Verified
  live: `/healthz` and `/readyz` 200, `/pricing` shows "Nemotron 3 Nano Omni"
  as visible text (the long name remains only as a search alias) and the
  `#76B900` fill in the rendered HTML.

## 12. Production payment readiness

| Item | Status |
| --- | --- |
| Production API environment | NOT VERIFIED - no production key |
| Public webhook endpoint registered | NOT VERIFIED - not configured |
| Return URL | VERIFIED in code (`APP_URL` + `/payment/{orderId}`); production value already `https://zonallm.my.id` |
| HTTPS availability | VERIFIED - production serves HTTPS |
| Webhook routing | Code VERIFIED locally (400/200 cases); production NOT VERIFIED |
| Server-side credential isolation | VERIFIED by review (server-only modules, no client exposure) |
| Canonical package amount validation | VERIFIED by tests |
| Transaction persistence | VERIFIED by tests/migrations |
| Payment-disabled behavior | VERIFIED - production pricing shows the disabled notice |
| Premium entitlement enforcement | VERIFIED by tests |
| Existing user/admin authorization | VERIFIED by review and existing tests |

Production credentials are unavailable, so live payments stay disabled:
**production-ready but live payment verification pending**.

## 13. Final UI verification checklist (for the owner)

Manual, in the browser - no automated browser QA was performed.

- [ ] Pricing page layout is consistent (three cards, hairline borders).
- [ ] Free, Pro, Ultra prices: `Rp0`, `Rp49.000`, `Rp149.000`.
- [ ] Standard and 12x options switch (`Rp470.000`, `Rp1.430.000`).
- [ ] Credit allocations match the canonical table.
- [ ] Official premium model logos render on Pro/Ultra.
- [ ] Light and dark mode are consistent.
- [ ] Layout is responsive (desktop, tablet, mobile).
- [ ] Purchase CTA: disabled with an explanation when payments are off; enabled when configured.
- [ ] Mayar checkout redirect opens the hosted page.
- [ ] Pending and result states are clear on `/payment/{orderId}`.
- [ ] Transaction history lists the purchase.
- [ ] Credit balance updates exactly once.
- [ ] Premium model access is granted after purchase.
- [ ] Returning to chat keeps the session working.

## 14. Rollback and recovery

| Item | Value |
| --- | --- |
| Previous production image digest | `sha256:ba318a36f88af52cfe45a0e164d7aa07c0b289f806e0e7d5d84942120e32a514` (tag `sha-5fa06e3...`) |
| Newly deployed image digest | `sha256:0dfc422d9d23fe6297db5f825066c705ae1f164e2f317647bacce901db4bd416` (commit `a70da21`) |
| Backup location and verification | Scheduled R2 archives `zonallm/v1/YYYY-MM-DD.tar` (per `altare.md`); current archive NOT VERIFIED |
| Database migration compatibility | `0023` and `0024` are additive; image rollback is safe only while the old image tolerates the extra columns and rows |
| Payment transaction recovery | Reconcile through `/payment/{orderId}` or `/pricing`; never edit payment rows by hand |
| Credit fulfillment recovery | Settlement is idempotent; a paid-but-unsettled row grants exactly once on reconciliation |

On a critical issue: disable new checkout, keep payment records, keep
reconciliation possible, restore the previous image only when compatible, never
restore a stale backup blindly, and get owner approval before destructive
recovery. Rollback cannot discard confirmed payments or duplicate grants because
settlement is guarded and the ledger rows are never deleted.

## 15. Documentation

Updated: `docs/mayar-integration.md` (commit `482e830`) - reconciliation, backup
and rollback procedures, and current verification limitations. Existing sections
already cover local sandbox setup, exact environment variables, webhook
configuration, testing procedure, production configuration, activation and
troubleshooting; production deployment stays in `docs/deployment/altare.md`.

## 16. Final decision

- P1 - Model Integration & Evaluation: **PARTIAL** (SubQ upstream balance).
- P2 - Pricing Redesign & Entitlement: **PASS**.
- P3 - Mayar Payment Integration: **IMPLEMENTATION COMPLETE - SANDBOX VERIFICATION PENDING**.
- P4 - Sandbox & Production Verification: **PARTIAL** - all local, code-level
  and public-production checks that need no credentials are verified; real
  sandbox checkout/payment/webhook and live payment verification are blocked on
  owner credentials and manual browser steps.

Final decision: **PARTIAL**.

Remaining blockers:

1. Owner provides the Mayar sandbox API key in `.env` (never in chat).
2. Port 3000 must be free (or `APP_URL` adjusted) before the sandbox checkout.
3. Owner completes a sandbox checkout in the browser; then fulfillment,
   idempotency, result page and history can be verified against the real
   provider.
4. Optional: approve a temporary tunnel to verify real webhook delivery.
5. Production activation needs the production key, a verified backup, Altare
   access and explicit owner approval.

## 17. Follow-up: enabling the P1 Nemotron models in existing environments

**Request**: make the two P1 Nemotron models usable by users (Laguna and SubQ
stay inactive).

**Root cause of their absence outside local development**: catalog rows are
data, and the startup bootstrap only seeds an **empty** catalog
(`bootstrapModelCatalog` returns `initialized: false` when any row exists).
Existing environments, including production, therefore never receive later
catalog additions from a redeploy.

**Change**: `0024_enable_nemotron_models.sql` - an additive, idempotent data
migration that inserts the two models with the exact P1 verified metadata
(scores, credit costs, tiers, capabilities, aliases, evidence) plus active
`model_settings` rows, using `ON CONFLICT DO NOTHING`. It never overwrites an
existing row or an admin's setting, and it does not touch Laguna or SubQ.

**Verification**:

- Ran twice inside a rolled-back transaction against the local database after
  deleting the rows: both inserts succeeded, a second apply changed nothing,
  and the recreated rows matched the original P1 rows exactly.
- `bun x drizzle-kit migrate`: applied locally (25/25 migrations), data no-op.
- Affected suites (`catalog-contract`, `catalog-identity`,
  `legacy-catalog-seed`, `model-catalog`, `model-catalog-db`, `entitlement`):
  28 passed, 14 skipped, 0 failed.
- Route smoke test through the local 9Router: both model ids answer with the
  requested served model.

**Remaining prerequisites for production**: the image is deployed (section 11);
the production 9Router must still have the NVIDIA provider configured and the
owner should sign in and send one message to each Nemotron model. Nemotron Nano
is premium, so it stays subject to the Pro/Ultra entitlement; Lightning is
standard.
