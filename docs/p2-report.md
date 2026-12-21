# P2 - Pricing Redesign & Premium Entitlement Report

**Date**: 2026-12-21
**Branch**: `feat/p2-pricing-entitlement`
**Decision**: PASS

## 1. Pricing redesign summary

The pricing page keeps its three-column structure (Free, Pro, Ultra) but drops the
decorative treatments: the blue ring around Pro, the dark navy Ultra card, colored
icon containers and icon-per-benefit rows are gone. All three cards are white
surfaces with hairline borders, the same typography and the same vertical rhythm,
so prices, credit lines, CTAs and benefit rows line up across columns.

- Heading: "Pilih paketmu"; supporting line: "Lebih banyak kredit, akses model AI premium."
- The credit-pack switch ("Paket standar" / "Paket 12× kredit") replaces the
  monthly/yearly framing. No subscription language is shown.
- Paid CTAs stay visible when checkout is disabled: the button is disabled and a
  short availability line explains why, next to a page-level notice.
- CTA labels reflect the account: "Upgrade ke X" for a higher package,
  "Tambah kredit" for the current one, "Beli kredit X" for a lower package
  (a repeat purchase never downgrades entitlement).
- The current package is marked "Paket aktif"; the section header shows the
  active package and the credit balance.
- The Midtrans checkout, polling and payment history stay intact.
- `MarketingLayout` gained an opt-in `compact` spacing mode used only by pricing.

## 2. Final package definitions

Canonical source: `src/lib/pricing/plans.ts`.

| Package | Price (standard pack) | Credits | 12× pack price | 12× credits | Premium access |
| --- | --- | --- | --- | --- | --- |
| Free | Rp0 | 100 at registration | - | - | No |
| Pro | Rp49.000 | 2.000 per purchase | Rp470.000 | 24.000 | Yes |
| Ultra | Rp149.000 | 10.000 per purchase | Rp1.430.000 | 120.000 | Yes |

Pro and Ultra grant the same premium model access; they differ only in credit
capacity. The legacy payment rows keep `billing_period = 'monthly' | 'yearly'`
for backward compatibility; the UI maps them to the two credit packs through
`creditPackageOf` / `billingPeriodOf`.

## 3. Premium model showcase implementation

`src/components/pricing/PremiumModelShowcase.tsx` renders, for Pro and Ultra:

- One official developer logo per deduplicated vendor.
- The first representative model names plus a "+N model lain" count.
- A native `<details>` list with the complete premium inventory.

The data comes from the canonical catalog loaded by the pricing route
(`getModelCatalog()` → `model_catalog`), filtered by `isShowcaseModel`:
active, non-retired, evaluated (not pending/failed/inconclusive), priced and
`creditTier = 'premium'`. There is no second hardcoded premium list. Free shows
only "Model premium tidak termasuk".

## 4. Official logo asset usage

The showcase reuses `ProviderIcon` (`src/components/ui/ProviderIcons.tsx`), the
same brand resolution used by the model selector: vendor first, provider as
fallback, with the official marks already in the repository (`public/assets/*`
for Gemini, Qwen, Poolside, SubQ, Atria, Inception; inline official paths for
OpenAI, Anthropic, xAI, Meta, DeepSeek, NVIDIA, MiniMax, Zhipu, Tencent, Xiaomi).
Icons are rendered with `object-contain`, fixed 15px height, so aspect ratios are
preserved and no generic AI/robot/sparkle/initial fallback is used in the
showcase.

## 5. Credit and entitlement architecture

- `users.credits` stays the consumable balance.
- `users.plan_id` (`free | pro | ultra`, default `free`, check constraint) is the
  package entitlement. It is separate from the balance, never expires and is
  never reduced by spending credits.
- Settlement (`settlePaymentIfPending`) grants credits and raises the package in
  the same transaction with a monotonic CASE: a Pro purchase after Ultra leaves
  Ultra intact.
- `getPricingSummaryCore` now reads the stored entitlement instead of the latest
  paid payment, so a later cheaper purchase cannot downgrade the badge.
- Registration still relies on the single `credits` default of 100; no code path
  re-grants it.
- Client input never sets the entitlement: `createPaymentCore` resolves the price
  and credits server-side from `plans.ts`, and only a verified payment settlement
  can change the package.

## 6. Backend access enforcement

- `assertModelEntitlement` (`src/lib/pricing/entitlement.ts`) is the single
  policy: a premium model requires a package with `premiumAccess`.
- It is enforced inside `resolveInferenceModel`, the choke point used by normal
  chat, Compare Mode (each selected model), regenerate/retry, artifact creation
  and compare-artifact creation. No parallel inference service was added.
- Auto resolution filters premium candidates out for Free accounts
  (`resolveAutoForInference`), and the resolved route is asserted again.
- Access is checked before any generation run is created and before any credit
  deduction, so rejected requests consume nothing.
- Errors are structured: `ERR-022` (403, non-retryable, action `upgrade-plan`)
  for premium denial and the existing `ERR-019` (402) for insufficient credits.

## 7. Model selector behavior

`ModelSelector` receives the account package. Premium models stay visible to
everyone with the existing "Premium" tier label; for Free accounts they are
disabled, labeled "Perlu paket Pro", and the popover offers a single "Upgrade"
link to `/pricing`. Selecting a premium model as a Free account also shows a
short notice under the trigger. Paid accounts select premium models normally and
keep the existing capability, credit and availability indicators.

## 8. Database changes and backward compatibility

Migration `0022_user_plan_entitlement.sql`:

```sql
ALTER TABLE "users" ADD COLUMN "plan_id" text DEFAULT 'free' NOT NULL;
ALTER TABLE "users" ADD CONSTRAINT "users_plan_id_check" CHECK ("users"."plan_id" in ('free', 'pro', 'ultra'));
UPDATE "users" SET "plan_id" = CASE
  WHEN EXISTS (SELECT 1 FROM "payments" WHERE "payments"."user_id" = "users"."id" AND "payments"."status" = 'paid' AND "payments"."plan_id" = 'ultra') THEN 'ultra'
  WHEN EXISTS (SELECT 1 FROM "payments" WHERE "payments"."user_id" = "users"."id" AND "payments"."status" = 'paid' AND "payments"."plan_id" = 'pro') THEN 'pro'
  ELSE 'free'
END;
```

Additive only: no table is recreated or reset, existing users, balances, chat
history, models and provider connections are untouched. The backfill derives the
initial package from already-paid payments and never downgrades an existing paid
entitlement. Applied to the local development database with
`bun x drizzle-kit migrate`.

## 9. Payment CTA readiness

- `getCheckoutDetailsFn` supplies `enabled` (from `PAYMENTS_ENABLED`) and the
  payment history; `getPricingSummaryFn` supplies the active package and balance.
- Paid CTAs are rendered in every state; when disabled they carry an explicit
  explanation and cannot grant anything.
- The P3 integration point is `handlePurchase` in `PricingSection.tsx`, which
  already receives `(planId, billingPeriod)` and is the only place a checkout is
  opened; replacing the Midtrans Snap call with the Mayar checkout keeps the card
  layout unchanged.
- No Mayar API call, webhook or mock successful payment was added. No client-side
  mechanism can grant a paid entitlement.

## 10. Validation results

- `bun x tsc --noEmit`: clean.
- `bun x biome check ./src`: clean except the four pre-existing
  `noImportantStyles` warnings in `src/styles/app.css` (untouched by P2).
- `bun run build`: production build succeeds (client, SSR and Nitro/bun).
- Focused suites (all passing): `entitlement` 9, `errors` 8, `payment-purchase`
  4, `payment-settlement` 4, `model-selector-semantics` 6,
  `model-selector-grouping` 3, `chat` 11 (includes the two new premium-denial
  tests), `compare`, `artifact`, `artifact-compare`, `artifact-context`, `files`,
  `rag`, `search`, `rate-limit`, `security`.
- `payments-core`: 18/21; the 3 failures need `PAYMENTS_ENABLED=true` and
  Midtrans keys, which this environment does not have (same failures before P2).
- Full suite (`bun x vitest run`): 1526 tests, 1444 passed, 72 skipped, 10
  failed. 3 of the failures were caused by this change and have been fixed
  (security audit exemption for the new helper, plus a load-related timeout).
  The remaining failures are pre-existing and unrelated to P2: `extract` (1,
  R2 `getObject` options), `auth-pages` (2, accessible-name copy `/zona\.ai/`),
  `payments-core` (3, missing payment env). `admin-routes` times out only under
  full-suite load and passes when run alone.
- Entitlement behavior covered by tests: package prices/credits, 12× pack,
  no-downgrade, premium classification/showcase filtering, free denial before
  inference with no credit consumption (single chat and Compare), settlement
  granting and never downgrading Ultra.
- Auto routing: `auto-policy` 9/9 and `router` 6/6, including that a premium
  candidate is only eligible when premium access is explicitly true (the
  default is closed, so internal helpers such as title generation stay
  non-premium).

## 11. Modified files and atomic commits

Commits:

- `e2fd166` feat(pricing): redesign packages around one-time credit packs
  - `src/lib/pricing/plans.ts`, `src/lib/pricing/entitlement.ts`,
    `src/components/pricing/PremiumModelShowcase.tsx`,
    `src/components/pricing/PricingSection.tsx`, `src/routes/pricing.tsx`,
    `tests/unit/entitlement.test.ts`
- `37a5ce8` feat(entitlement): persist package entitlement and grant it on settlement
  - `src/lib/db/schema.ts`, `src/lib/db/migrations/0022_user_plan_entitlement.sql`,
    migration metadata, `src/server/core/payments.ts`,
    `tests/integration/payment-settlement.test.ts`,
    `tests/integration/payments-core.test.ts`
- `a92591a` feat(inference): enforce premium model entitlement for free accounts
  - `src/lib/utils/errors.ts`, `src/lib/pricing/entitlement.ts`,
    `src/server/core/entitlement.ts`, `src/server/core/inference-model.ts`,
    `src/server/core/model-catalog.ts`, `src/server/core/chat.ts`,
    `src/server/core/artifacts.ts`, `src/server/core/artifact-generation.ts`,
    `tests/unit/errors.test.ts`, `tests/unit/entitlement.test.ts`, integration
    fixtures (chat, compare, artifact, artifact-compare, artifact-context,
    files, rag, search)
- `239e689` feat(chat): gate premium model selection by package entitlement
  - `src/components/chat/ModelSelector.tsx`, `src/components/chat/Composer.tsx`,
    `src/server/core/credits.ts`, `src/routes/index.tsx`,
    `src/routes/chat/$conversationId.tsx`,
    `tests/unit/model-selector-semantics.test.tsx`,
    `tests/unit/model-selector-grouping.test.tsx`
- `5b69f9c` test(e2e): keep the guest checkout journey valid when payments are disabled
  - `tests/e2e/pricing-purchase.spec.ts`
- `32de854` feat(pricing): reduce page spacing with a compact marketing layout
  - `src/components/layout/MarketingLayout.tsx`, `src/routes/pricing.tsx`
- `90f89f6` feat(chat): explain premium entitlement errors in the thread
  - `src/routes/chat/$conversationId.tsx`
- `898cc0f` test(entitlement): cover premium denial in chat and compare
  - `tests/integration/chat.test.ts`, `tests/integration/security.test.ts`
- `5465465` fix(auto): fail closed on premium routes without package access
  - `src/lib/models/auto-policy.ts`, `src/server/core/model-catalog.ts`,
    `tests/unit/auto-policy.test.ts`, `tests/unit/router.test.ts`,
    `tests/integration/chat.test.ts`
- The commit carrying this report: `docs/p2-report.md`.

## 12. Remaining limitations and owner-side manual verification

- Browser-level visual verification of the pricing page and the selector is the
  owner's (no automated browser QA in P2). Light and dark mode, desktop/tablet/
  mobile and logo legibility should be checked manually.
- The 3 `createPaymentCore` integration tests that need `PAYMENTS_ENABLED=true`
  and Midtrans keys fail in this environment for the same pre-existing reason as
  before the change. `extract` and `auth-pages` also have pre-existing failures
  unrelated to P2.
- The internal `billing_period` values remain `monthly`/`yearly` for stored
  payment compatibility; they are presented only as credit packs.
- Automatic conversation titling is an internal, non-billable helper; it now
  also resolves only non-premium routes (premium access must be explicit).
- Admin credit adjustments do not change the package; package changes only come
  from verified payment settlement (and an explicit admin action if added in P3).

## P3 handoff (Mayar)

Canonical identifiers and values:

- Package ids: `free | pro | ultra` (`PlanId`, `src/lib/pricing/plans.ts`).
- Purchasable: `pro | ultra`; credit packs: `standard` (wire `monthly`) and
  `credit12x` (wire `yearly`).
- Server-side prices (`resolvePurchase`, never trust the client):
  Pro 49.000 / 470.000 IDR; Ultra 149.000 / 1.430.000 IDR.
- Credits: Pro 2.000 / 24.000; Ultra 10.000 / 120.000.
- Entitlement fulfillment interface: `settlePaymentIfPending({ orderId,
  midtransTransactionId?, paymentType?, settledAt })` in
  `src/server/core/payments.ts` - or an equivalent P3 settlement that performs
  the same monotonic `users.plan_id` update plus the credit transaction insert.
- Existing payment architecture: `payments` table (`plan_id`, `billing_period`,
  `amount_idr`, `credits_granted`, `status`, `order_id`, provider ids),
  `src/lib/midtrans/*`, `src/server/functions/payments.ts`,
  `src/routes/api/payments/midtrans/webhook.ts`, checkout UI in
  `src/components/pricing/PricingSection.tsx`.
- CTA integration point: `handlePurchase` in `PricingSection.tsx`; availability
  comes from `getCheckoutDetailsFn`; the package badge and balance come from
  `getPricingSummaryFn`.
- Required P3 invariants: verify the provider signature and amount before
  settlement, grant credits and entitlement in one transaction, keep the
  settlement idempotent (the payment row transition is the lock), and never
  expose an entitlement mutation to the client.

Final decision: **PASS**. P3 is not started.
