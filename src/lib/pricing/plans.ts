export type PlanId = 'free' | 'pro' | 'ultra'

export const PLAN_IDS = ['free', 'pro', 'ultra'] as const

export const DEFAULT_PLAN_ID: PlanId = 'free'

/** Credits a new account receives once, at registration. */
export const REGISTRATION_CREDITS = 100

/** One-time credits granted with the automatic Pro trial. */
export const TRIAL_CREDITS = 300

/** Automatic Pro trial length: seven days. */
export const TRIAL_DURATION_HOURS = 168

/** Plan the automatic trial grants access to. */
export const TRIAL_PLAN_ID = 'pro'

export const PRICING_CURRENCY = 'IDR'

const PLAN_RANK: Record<PlanId, number> = { free: 0, pro: 1, ultra: 2 }

/**
 * Credit packs are prepaid one-time purchases, not subscriptions.
 * `standard` is one month of credits, `credit12x` is the discounted 12x pack.
 * The legacy wire ids (`monthly`/`yearly`) are kept for stored payments.
 */
export type CreditPackageId = 'standard' | 'credit12x'

export const CREDIT_PACKAGE_LABELS: Record<CreditPackageId, string> = {
  standard: 'Paket standar',
  credit12x: 'Paket 12× kredit',
}

export interface PricingPlan {
  id: PlanId
  name: string
  tagline: string
  /** One-time price of the standard credit pack. */
  priceIdr: number
  /** Credits granted by one standard purchase. */
  credits: number
  /** One-time price of the 12x credit pack. */
  price12xIdr: number
  /** Credits granted by one 12x purchase. */
  credits12x: number
  /** Maximum accepted user messages allowed in a single conversation. */
  maxMessagesPerConversation: number
  premiumAccess: boolean
}

export const pricingPlans: PricingPlan[] = [
  {
    id: 'free',
    name: 'Free',
    tagline: 'Untuk memulai percakapan dengan AI.',
    priceIdr: 0,
    credits: REGISTRATION_CREDITS,
    price12xIdr: 0,
    credits12x: 0,
    maxMessagesPerConversation: 30,
    premiumAccess: false,
  },
  {
    id: 'pro',
    name: 'Pro',
    tagline: 'Lebih banyak kredit dan akses model premium.',
    priceIdr: 49000,
    credits: 2000,
    price12xIdr: 470000,
    credits12x: 24000,
    maxMessagesPerConversation: 100,
    premiumAccess: true,
  },
  {
    id: 'ultra',
    name: 'Ultra',
    tagline: 'Kredit lebih besar untuk penggunaan intensif.',
    priceIdr: 149000,
    credits: 10000,
    price12xIdr: 1430000,
    credits12x: 120000,
    maxMessagesPerConversation: 200,
    premiumAccess: true,
  },
]

export function isPlanId(value: string): value is PlanId {
  return (PLAN_IDS as readonly string[]).includes(value)
}

export function getPlanById(id: PlanId): PricingPlan {
  return pricingPlans.find((plan) => plan.id === id) ?? pricingPlans[0]
}

/** The stronger of two packages; a purchase never downgrades entitlement. */
export function highestPlan(a: PlanId, b: PlanId): PlanId {
  return PLAN_RANK[a] >= PLAN_RANK[b] ? a : b
}

export function planRank(id: PlanId): number {
  return PLAN_RANK[id]
}

export function hasPremiumAccess(id: PlanId): boolean {
  return getPlanById(id).premiumAccess
}

export function formatPrice(idr: number): string {
  return `Rp${new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 0,
  }).format(idr)}`
}

export type PurchasablePlanId = 'pro' | 'ultra'
export type BillingPeriod = 'monthly' | 'yearly'

const PURCHASABLE_PLAN_IDS: readonly string[] = ['pro', 'ultra']
const BILLING_PERIODS: readonly string[] = ['monthly', 'yearly']

export function isPurchasablePlan(planId: string): planId is PurchasablePlanId {
  return PURCHASABLE_PLAN_IDS.includes(planId)
}

export function isBillingPeriod(value: string): value is BillingPeriod {
  return BILLING_PERIODS.includes(value)
}

/** Legacy wire value → credit pack shown in the UI. */
export function creditPackageOf(period: BillingPeriod): CreditPackageId {
  return period === 'yearly' ? 'credit12x' : 'standard'
}

/** Credit pack shown in the UI → legacy wire value stored with payments. */
export function billingPeriodOf(packageId: CreditPackageId): BillingPeriod {
  return packageId === 'credit12x' ? 'yearly' : 'monthly'
}

export interface ResolvedPurchase {
  planId: PurchasablePlanId
  billingPeriod: BillingPeriod
  amountIdr: number
  creditsGranted: number
}

export function resolvePurchase(
  planId: PurchasablePlanId,
  billingPeriod: BillingPeriod,
): ResolvedPurchase {
  const plan = getPlanById(planId)
  const twelveTimes = billingPeriod === 'yearly'
  return {
    planId,
    billingPeriod,
    amountIdr: twelveTimes ? plan.price12xIdr : plan.priceIdr,
    creditsGranted: twelveTimes ? plan.credits12x : plan.credits,
  }
}
