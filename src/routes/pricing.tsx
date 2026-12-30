import { createFileRoute } from '@tanstack/react-router'
import { useEffect } from 'react'
import { MarketingLayout } from '@/components/layout/MarketingLayout'
import { PricingSection } from '@/components/pricing/PricingSection'
import { authClient } from '@/lib/auth/auth-client'
import {
  CREDIT_PACKAGE_LABELS,
  creditPackageOf,
  formatPrice,
  getPlanById,
  isBillingPeriod,
  isPlanId,
} from '@/lib/pricing/plans'
import { publicPageHead } from '@/lib/seo/public-pages'
import { getCreditBalanceFn } from '@/server/functions/credits'
import { getModelCatalog } from '@/server/functions/models'
import {
  getCheckoutDetailsFn,
  getPricingSummaryFn,
} from '@/server/functions/payments'
import { getOptionalSession } from '@/server/functions/session'

export const Route = createFileRoute('/pricing')({
  head: () => publicPageHead('/pricing'),
  staleTime: 60_000,
  loader: async () => {
    const session = await getOptionalSession()
    const summary = session ? await getPricingSummaryFn() : null
    const [credit, checkout, catalog] = await Promise.all([
      session ? getCreditBalanceFn() : Promise.resolve(null),
      getCheckoutDetailsFn(),
      getModelCatalog(),
    ])
    return { session, summary, credit, checkout, catalog }
  },
  component: PricingPage,
})

function PricingPage() {
  const loaderData = Route.useLoaderData()
  const serverSession = loaderData?.session
  const summary = loaderData?.summary ?? null
  const { data: clientSession, isPending } = authClient.useSession()

  useEffect(() => {
    if (serverSession && !clientSession) {
      authClient.hydrateSession(serverSession)
    }
  }, [serverSession, clientSession])

  const activeSession = clientSession ?? serverSession ?? null
  const authState = activeSession?.user
    ? 'authenticated'
    : isPending && !activeSession
      ? 'loading'
      : 'unauthenticated'

  return (
    <MarketingLayout
      user={activeSession?.user}
      authState={authState}
      title="Pilih paketmu"
      subtitle="Lebih banyak kredit, akses model AI premium."
      maxWidth="wide"
      compact
    >
      <PricingSection
        activePlanId={
          loaderData.credit?.planId ?? summary?.activePlanId ?? 'free'
        }
        entitlement={loaderData.credit?.entitlement ?? null}
        isAuthenticated={Boolean(activeSession?.user)}
        paymentsEnabled={loaderData.checkout.enabled}
        premiumModels={loaderData.catalog}
        balance={loaderData.credit?.balance ?? summary?.balance}
      />
      {loaderData.checkout.history.length > 0 && (
        <section className="mt-8 rounded-xl border border-hairline bg-pure-white p-6">
          <h2 className="mb-3 text-[15px] font-semibold text-ink">
            Riwayat pembelian terbaru
          </h2>
          <ul className="divide-y divide-hairline">
            {loaderData.checkout.history.map((payment) => (
              <li
                key={payment.orderId}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-[13px] text-graphite"
              >
                <span>
                  {isPlanId(payment.planId)
                    ? getPlanById(payment.planId).name
                    : payment.planId.toUpperCase()}{' '}
                  ·{' '}
                  {
                    CREDIT_PACKAGE_LABELS[
                      creditPackageOf(
                        isBillingPeriod(payment.billingPeriod)
                          ? payment.billingPeriod
                          : 'monthly',
                      )
                    ]
                  }{' '}
                  · {formatPrice(payment.amountIdr)} ·{' '}
                  {payment.creditsGranted.toLocaleString('id-ID')} kredit
                </span>
                <span>
                  {payment.status === 'paid'
                    ? 'Dibayar'
                    : payment.status === 'pending' ||
                        payment.status === 'creating'
                      ? 'Menunggu pembayaran'
                      : 'Tidak selesai'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </MarketingLayout>
  )
}
