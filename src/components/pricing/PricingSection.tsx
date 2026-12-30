import { Loading03Icon, Tick01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useRouter } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { trackAnalyticsEvent } from '@/lib/analytics/analytics'
import { loadSnapJs } from '@/lib/midtrans/snap-client'
import type { EntitlementModel } from '@/lib/pricing/entitlement'
import {
  type EntitlementSummary,
  presentEntitlement,
} from '@/lib/pricing/entitlement-summary'
import {
  type BillingPeriod,
  billingPeriodOf,
  CREDIT_PACKAGE_LABELS,
  type CreditPackageId,
  formatPrice,
  isPurchasablePlan,
  type PlanId,
  type PricingPlan,
  type PurchasablePlanId,
  planRank,
  pricingPlans,
  resolvePurchase,
} from '@/lib/pricing/plans'
import { cn } from '@/lib/utils'
import {
  PAYMENT_POLL_INTERVAL_MS,
  PAYMENT_POLL_MAX_ATTEMPTS,
} from '@/lib/utils/constants'
import { serverErrorMessage } from '@/lib/utils/errors'
import {
  createPaymentFn,
  getPaymentStatusFn,
} from '@/server/functions/payments'
import { PremiumModelShowcase } from './PremiumModelShowcase'

type PurchaseState =
  | 'idle'
  | 'creating'
  | 'awaiting'
  | 'paid'
  | 'pending'
  | 'failed'

interface PurchaseInfo {
  planId: PurchasablePlanId
  orderId: string | null
  state: PurchaseState
  error?: string
}

const PLAN_BENEFITS = ['Compare Mode hingga 4 model', 'Pencarian web'] as const
const FOCUS_RING_CLASS =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-notion-blue/35 focus-visible:ring-offset-2 focus-visible:ring-offset-pure-white'

function priceOf(plan: PricingPlan, creditPackage: CreditPackageId): number {
  if (!isPurchasablePlan(plan.id)) return 0
  return resolvePurchase(plan.id, billingPeriodOf(creditPackage)).amountIdr
}

function creditsOf(plan: PricingPlan, creditPackage: CreditPackageId): number {
  if (!isPurchasablePlan(plan.id)) return plan.credits
  return resolvePurchase(plan.id, billingPeriodOf(creditPackage)).creditsGranted
}

function actionLabel(
  plan: PricingPlan,
  activePlanId: PlanId,
  isAuthenticated: boolean,
  paymentsEnabled: boolean,
  isTrialGoverning: boolean,
): string {
  if (plan.id === 'free') {
    return activePlanId === 'free' ? 'Paket saat ini' : 'Paket dasar'
  }
  if (!paymentsEnabled) return 'Pembelian belum tersedia'
  if (!isAuthenticated) return `Masuk untuk memilih ${plan.name}`
  if (plan.id === activePlanId) {
    return isTrialGoverning ? `Upgrade ke ${plan.name}` : 'Tambah kredit'
  }
  if (planRank(plan.id) > planRank(activePlanId)) {
    return `Upgrade ke ${plan.name}`
  }
  return `Beli kredit ${plan.name}`
}

function PlanCard({
  plan,
  creditPackage,
  activePlanId,
  isAuthenticated,
  paymentsEnabled,
  isTrialGoverning,
  purchaseState,
  purchaseError,
  premiumModels,
  onPurchase,
  onCheckStatus,
}: {
  plan: PricingPlan
  creditPackage: CreditPackageId
  activePlanId: PlanId
  isAuthenticated: boolean
  paymentsEnabled: boolean
  isTrialGoverning: boolean
  purchaseState: PurchaseState
  purchaseError?: string
  premiumModels: readonly EntitlementModel[]
  onPurchase: (billingPeriod: BillingPeriod) => void
  onCheckStatus: () => void
}) {
  const isFree = plan.id === 'free'
  const isCurrent = plan.id === activePlanId
  const isBusy = purchaseState === 'creating' || purchaseState === 'awaiting'
  const price = priceOf(plan, creditPackage)
  const credits = creditsOf(plan, creditPackage)
  const buttonDisabled = isFree || isBusy || !paymentsEnabled
  const showTick = !isBusy && !isCurrent && paymentsEnabled
  const currentBadgeLabel =
    isCurrent && isTrialGoverning ? 'Trial aktif' : 'Paket aktif'
  const label = actionLabel(
    plan,
    activePlanId,
    isAuthenticated,
    paymentsEnabled,
    isTrialGoverning,
  )

  return (
    <article
      data-testid={`plan-card-${plan.id}`}
      className={cn(
        'flex h-full flex-col rounded-xl border bg-pure-white p-6',
        isCurrent ? 'border-hairline-strong' : 'border-hairline',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[17px] font-semibold tracking-[-0.011em] text-ink">
          {plan.name}
        </h3>
        {isCurrent && (
          <span
            data-testid={`plan-current-${plan.id}`}
            className="rounded-full border border-hairline px-2 py-0.5 text-[10.5px] font-medium text-graphite"
          >
            {currentBadgeLabel}
          </span>
        )}
      </div>
      <p className="mt-1.5 min-h-[38px] text-[13px] leading-relaxed text-graphite">
        {plan.tagline}
      </p>

      <div className="mt-4 flex items-baseline gap-1.5">
        <span className="text-[36px] leading-none font-semibold tracking-[-0.036em] text-ink">
          {price === 0 ? 'Rp0' : formatPrice(price)}
        </span>
        {!isFree && (
          <span className="text-[12.5px] text-graphite">sekali bayar</span>
        )}
      </div>
      <p className="mt-2 text-[12.5px] text-graphite">
        {isFree
          ? `${credits.toLocaleString('id-ID')} kredit saat mendaftar`
          : `${credits.toLocaleString('id-ID')} kredit per pembelian`}
      </p>

      <button
        type="button"
        data-testid={`plan-button-${plan.id}`}
        disabled={buttonDisabled}
        aria-label={
          !isFree && !paymentsEnabled
            ? `${plan.name}: pembelian belum tersedia`
            : undefined
        }
        onClick={() => onPurchase(billingPeriodOf(creditPackage))}
        className={cn(
          'mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-lg text-[13.5px] font-medium transition-colors duration-200 disabled:cursor-not-allowed',
          FOCUS_RING_CLASS,
          isFree
            ? 'border border-hairline bg-paper text-graphite disabled:opacity-100'
            : 'bg-accent text-white hover:bg-accent-hover disabled:opacity-55',
        )}
      >
        {isBusy && (
          <HugeiconsIcon
            icon={Loading03Icon}
            size={15}
            strokeWidth={2}
            className="animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
        )}
        {label}
        {showTick && !isFree && (
          <HugeiconsIcon
            icon={Tick01Icon}
            size={15}
            strokeWidth={2}
            aria-hidden="true"
          />
        )}
      </button>

      <div className="my-5 h-px bg-hairline" />

      <div className="flex flex-1 flex-col">
        <ul className="space-y-2.5">
          <li className="flex items-start gap-2 text-[13px] leading-snug text-ink">
            <HugeiconsIcon
              icon={Tick01Icon}
              size={14}
              strokeWidth={2}
              className="mt-0.5 shrink-0 text-stone"
              aria-hidden="true"
            />
            {plan.premiumAccess ? 'Model standar dan premium' : 'Model standar'}
          </li>
          <li className="flex items-start gap-2 text-[13px] leading-snug text-ink">
            <HugeiconsIcon
              icon={Tick01Icon}
              size={14}
              strokeWidth={2}
              className="mt-0.5 shrink-0 text-stone"
              aria-hidden="true"
            />
            Hingga {plan.maxMessagesPerConversation} pesan per percakapan
          </li>
          {PLAN_BENEFITS.map((benefit) => (
            <li
              key={benefit}
              className="flex items-start gap-2 text-[13px] leading-snug text-ink"
            >
              <HugeiconsIcon
                icon={Tick01Icon}
                size={14}
                strokeWidth={2}
                className="mt-0.5 shrink-0 text-stone"
                aria-hidden="true"
              />
              {benefit}
            </li>
          ))}
        </ul>

        <div className="mt-5 border-t border-hairline pt-4">
          {plan.premiumAccess ? (
            <PremiumModelShowcase models={premiumModels} />
          ) : (
            <p className="text-[12.5px] leading-snug text-stone">
              Model premium tidak termasuk
            </p>
          )}
        </div>
      </div>

      {purchaseState === 'paid' && (
        <div
          data-testid="payment-status-paid"
          className="mt-4 border-t border-hairline pt-3 text-[12px] text-graphite"
        >
          Kredit ditambahkan.
        </div>
      )}
      {purchaseState === 'pending' && (
        <div
          data-testid="payment-status-pending"
          className="mt-4 border-t border-hairline pt-3 text-[12px] text-graphite"
        >
          <span>Menunggu pembayaran.</span>{' '}
          <button
            type="button"
            onClick={onCheckStatus}
            className="font-medium text-notion-blue underline underline-offset-2"
          >
            Cek status
          </button>
        </div>
      )}
      {purchaseState === 'failed' && (
        <div
          data-testid="payment-status-failed"
          className="mt-4 border-t border-hairline pt-3 text-[12px] text-graphite"
        >
          <span>{purchaseError ?? 'Pembayaran gagal.'}</span>{' '}
          <button
            type="button"
            onClick={() => onPurchase(billingPeriodOf(creditPackage))}
            className="font-medium text-notion-blue underline underline-offset-2"
          >
            Coba lagi
          </button>
        </div>
      )}
    </article>
  )
}

function CreditPackSwitch({
  value,
  onChange,
}: {
  value: CreditPackageId
  onChange: (value: CreditPackageId) => void
}) {
  return (
    <div className="inline-flex items-center rounded-lg border border-hairline bg-pure-white p-1">
      {(Object.keys(CREDIT_PACKAGE_LABELS) as CreditPackageId[]).map((id) => (
        <button
          key={id}
          type="button"
          data-testid={`credit-pack-${id}`}
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={cn(
            'h-8 rounded-md px-3.5 text-[12.5px] font-medium transition-colors duration-200',
            FOCUS_RING_CLASS,
            value === id
              ? 'bg-ink text-pure-white'
              : 'text-graphite hover:text-ink',
          )}
        >
          {CREDIT_PACKAGE_LABELS[id]}
        </button>
      ))}
    </div>
  )
}

export function PricingSection({
  activePlanId,
  entitlement,
  isAuthenticated,
  paymentsEnabled,
  premiumModels = [],
  balance,
}: {
  activePlanId: PlanId
  entitlement?: EntitlementSummary | null
  isAuthenticated: boolean
  paymentsEnabled: boolean
  premiumModels?: readonly EntitlementModel[]
  balance?: number
}) {
  const router = useRouter()
  const [creditPackage, setCreditPackage] =
    useState<CreditPackageId>('standard')
  const [purchase, setPurchase] = useState<PurchaseInfo | null>(null)
  const pollingRef = useRef<string | null>(null)
  const presentation = presentEntitlement(activePlanId, entitlement)
  const isTrialGoverning =
    entitlement?.trialActive === true &&
    entitlement.adminGranted !== true &&
    entitlement.source === 'trial'

  async function pollPaymentStatus(
    orderId: string,
  ): Promise<'paid' | 'pending' | 'failed'> {
    for (let attempt = 0; attempt < PAYMENT_POLL_MAX_ATTEMPTS; attempt += 1) {
      const result = await getPaymentStatusFn({ data: { orderId } })
      if (result.status === 'paid') return 'paid'
      if (
        result.status === 'failed' ||
        result.status === 'cancelled' ||
        result.status === 'expired'
      ) {
        return 'failed'
      }
      await new Promise<void>((resolve) => {
        setTimeout(() => resolve(), PAYMENT_POLL_INTERVAL_MS)
      })
    }
    return 'pending'
  }

  async function checkStatus(_planId: PurchasablePlanId, orderId: string) {
    if (pollingRef.current === orderId) return
    pollingRef.current = orderId
    try {
      const outcome = await pollPaymentStatus(orderId)
      if (pollingRef.current !== orderId) return
      setPurchase((current) => {
        if (!current || current.orderId !== orderId) return current
        return { ...current, state: outcome }
      })
      if (outcome === 'paid') void router.invalidate()
    } finally {
      if (pollingRef.current === orderId) pollingRef.current = null
    }
  }

  async function handlePurchase(
    planId: PurchasablePlanId,
    billingPeriod: BillingPeriod,
  ) {
    if (!isAuthenticated) {
      void router.navigate({ to: '/auth/sign-in' })
      return
    }
    setPurchase({ planId, orderId: null, state: 'creating' })
    let orderId: string | null = null
    try {
      const created = await createPaymentFn({ data: { planId, billingPeriod } })
      orderId = created.orderId
      setPurchase({ planId, orderId, state: 'awaiting' })
      if (created.provider === 'mayar') {
        window.location.assign(created.checkoutUrl)
        return
      }
      const snap = await loadSnapJs(created.clientKey, created.isProduction)
      snap.pay(created.snapToken, {
        onSuccess: () => void checkStatus(planId, created.orderId),
        onPending: () => void checkStatus(planId, created.orderId),
        onError: () => void checkStatus(planId, created.orderId),
        onClose: () => void checkStatus(planId, created.orderId),
      })
    } catch (error) {
      setPurchase({
        planId,
        orderId,
        state: 'failed',
        error: serverErrorMessage(error, 'Checkout gagal dimulai. Coba lagi.'),
      })
    }
  }

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <CreditPackSwitch value={creditPackage} onChange={setCreditPackage} />
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-graphite">
          {balance !== undefined && (
            <span data-testid="pricing-balance">
              Saldo kredit: {balance.toLocaleString('id-ID')}
            </span>
          )}
          <span data-testid="pricing-active-plan">
            Paket aktif:{' '}
            <strong className="font-medium text-ink">
              {presentation.planLabel}
            </strong>
          </span>
          {presentation.detail && (
            <span data-testid="pricing-plan-detail" className="text-stone">
              {presentation.detail}
            </span>
          )}
          {presentation.expiryNote && (
            <span data-testid="pricing-plan-expiry" className="text-stone">
              {presentation.expiryNote}
            </span>
          )}
        </div>
      </div>

      <div className="grid items-stretch gap-5 md:grid-cols-3">
        {pricingPlans.map((plan) => {
          const isActivePurchase = purchase?.planId === plan.id
          const purchaseState: PurchaseState =
            isActivePurchase && purchase ? purchase.state : 'idle'
          const purchaseOrderId =
            isActivePurchase && purchase ? purchase.orderId : null
          return (
            <PlanCard
              key={plan.id}
              plan={plan}
              creditPackage={creditPackage}
              activePlanId={activePlanId}
              isAuthenticated={isAuthenticated}
              paymentsEnabled={paymentsEnabled}
              isTrialGoverning={isTrialGoverning && plan.id === activePlanId}
              purchaseState={purchaseState}
              purchaseError={
                isActivePurchase && purchase ? purchase.error : undefined
              }
              premiumModels={premiumModels}
              onPurchase={(billingPeriod) => {
                if (isPurchasablePlan(plan.id)) {
                  if (
                    planRank(plan.id) > planRank(activePlanId) ||
                    (plan.id === activePlanId && isTrialGoverning)
                  ) {
                    trackAnalyticsEvent('upgrade_clicked')
                  }
                  void handlePurchase(plan.id, billingPeriod)
                }
              }}
              onCheckStatus={() => {
                if (purchaseOrderId !== null && isPurchasablePlan(plan.id)) {
                  void checkStatus(plan.id, purchaseOrderId)
                }
              }}
            />
          )
        })}
      </div>
    </div>
  )
}
