import { createFileRoute } from '@tanstack/react-router'
import { useEffect } from 'react'
import { MarketingLayout } from '@/components/layout/MarketingLayout'
import { PricingSection } from '@/components/pricing/PricingSection'
import { authClient } from '@/lib/auth/auth-client'
import { formatPrice } from '@/lib/pricing/plans'
import {
  getCheckoutDetailsFn,
  getPricingSummaryFn,
} from '@/server/functions/payments'
import { getOptionalSession } from '@/server/functions/session'

export const Route = createFileRoute('/pricing')({
  staleTime: 60_000,
  loader: async () => {
    const session = await getOptionalSession()
    const summary = session ? await getPricingSummaryFn() : null
    const checkout = await getCheckoutDetailsFn()
    return { session, summary, checkout }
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
      title="Pilih paket yang paling tepat untukmu"
      subtitle="Mulai gratis, lalu naikkan kapasitas kredit dan fitur saat kamu butuh lebih banyak."
      maxWidth="wide"
    >
      <PricingSection
        activePlanId={summary?.activePlanId ?? 'free'}
        isAuthenticated={Boolean(activeSession?.user)}
        paymentsEnabled={loaderData.checkout.enabled}
      />
      {loaderData.checkout.history.length > 0 && (
        <section className="mt-8 rounded-xl border border-hairline bg-pure-white p-6">
          <h2 className="mb-3 font-semibold">Riwayat pembelian terbaru</h2>
          <ul className="divide-y divide-hairline">
            {loaderData.checkout.history.map((payment) => (
              <li
                key={payment.orderId}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
              >
                <span>
                  {payment.planId.toUpperCase()} ·{' '}
                  {formatPrice(payment.amountIdr)} ·{' '}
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
