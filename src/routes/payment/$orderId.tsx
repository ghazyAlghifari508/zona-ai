import { Loading03Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { MarketingLayout } from '@/components/layout/MarketingLayout'
import {
  CREDIT_PACKAGE_LABELS,
  creditPackageOf,
  formatPrice,
  getPlanById,
  isBillingPeriod,
  isPlanId,
} from '@/lib/pricing/plans'
import {
  PAYMENT_POLL_INTERVAL_MS,
  PAYMENT_POLL_MAX_ATTEMPTS,
} from '@/lib/utils/constants'
import { getPaymentResultFn } from '@/server/functions/payments'
import { getOptionalSession } from '@/server/functions/session'

export const Route = createFileRoute('/payment/$orderId')({
  loader: async ({ params }) => {
    const session = await getOptionalSession()
    if (!session?.user) throw redirect({ to: '/auth/sign-in' })
    const result = await getPaymentResultFn({
      data: { orderId: params.orderId },
    })
    return { result, user: session.user }
  },
  component: PaymentResultPage,
})

type PaymentResult = Awaited<ReturnType<typeof getPaymentResultFn>>

function statusTitle(status: string): string {
  if (status === 'paid') return 'Pembayaran berhasil'
  if (status === 'failed' || status === 'cancelled' || status === 'expired') {
    return 'Pembayaran tidak selesai'
  }
  return 'Menunggu pembayaran'
}

function PaymentResultPage() {
  const { result: initial, user } = Route.useLoaderData()
  const { orderId } = Route.useParams()
  const [result, setResult] = useState<PaymentResult>(initial)
  const [checking, setChecking] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const checkingRef = useRef(false)

  const isPending = result.status === 'pending' || result.status === 'creating'

  const refresh = useCallback(async () => {
    if (checkingRef.current) return
    checkingRef.current = true
    setChecking(true)
    try {
      setResult(await getPaymentResultFn({ data: { orderId } }))
      setUnavailable(false)
    } catch {
      setUnavailable(true)
    } finally {
      checkingRef.current = false
      setChecking(false)
    }
  }, [orderId])

  useEffect(() => {
    if (!isPending) return
    let attempts = 0
    let cancelled = false
    const timer = setInterval(() => {
      attempts += 1
      if (attempts > PAYMENT_POLL_MAX_ATTEMPTS) {
        clearInterval(timer)
        return
      }
      if (!cancelled) void refresh()
    }, PAYMENT_POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [isPending, refresh])

  const plan = getPlanById(isPlanId(result.planId) ? result.planId : 'free')
  const creditPackage = creditPackageOf(
    isBillingPeriod(result.billingPeriod) ? result.billingPeriod : 'monthly',
  )
  const isPaid = result.status === 'paid'
  const isFinished =
    result.status === 'failed' ||
    result.status === 'cancelled' ||
    result.status === 'expired'

  return (
    <MarketingLayout
      user={user}
      authState="authenticated"
      title="Status pembayaran"
      subtitle="Ringkasan pembelian dan saldo akunmu."
      maxWidth="narrow"
      compact
    >
      <section
        data-testid="payment-result"
        aria-live="polite"
        className="rounded-xl border border-hairline bg-pure-white p-6"
      >
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[17px] font-semibold tracking-[-0.011em] text-ink">
            {statusTitle(result.status)}
          </h2>
          {checking && (
            <HugeiconsIcon
              icon={Loading03Icon}
              size={16}
              strokeWidth={2}
              className="animate-spin motion-reduce:animate-none text-stone"
              aria-hidden="true"
            />
          )}
        </div>

        <p className="mt-1.5 text-[13px] leading-relaxed text-graphite">
          {isPaid
            ? 'Kredit dan akses paket sudah ditambahkan ke akunmu.'
            : isFinished
              ? 'Tidak ada kredit yang ditambahkan untuk pembayaran ini.'
              : 'Selesaikan pembayaran di halaman Mayar. Halaman ini diperbarui otomatis.'}
        </p>

        <dl className="mt-5 space-y-2.5 border-t border-hairline pt-4 text-[13px]">
          <div className="flex items-center justify-between gap-4">
            <dt className="text-graphite">Paket</dt>
            <dd className="font-medium text-ink">
              {plan.name} · {CREDIT_PACKAGE_LABELS[creditPackage]}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-graphite">Jumlah</dt>
            <dd className="font-medium text-ink tabular-nums">
              {formatPrice(result.amountIdr)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-graphite">Kredit</dt>
            <dd className="font-medium text-ink tabular-nums">
              {result.creditsGranted.toLocaleString('id-ID')}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-graphite">Status</dt>
            <dd
              data-testid="payment-result-status"
              className="font-medium text-ink"
            >
              {result.status}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-graphite">Saldo kredit</dt>
            <dd className="font-medium text-ink tabular-nums">
              {result.balance.toLocaleString('id-ID')}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-graphite">Paket aktif</dt>
            <dd className="font-medium text-ink">
              {getPlanById(result.activePlanId).name}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4">
            <dt className="text-graphite">Nomor pesanan</dt>
            <dd className="max-w-[60%] truncate font-mono text-[11.5px] text-graphite">
              {result.orderId}
            </dd>
          </div>
        </dl>

        {unavailable && (
          <p
            data-testid="payment-result-unavailable"
            className="mt-4 border-t border-hairline pt-3 text-[12px] text-graphite"
          >
            Status pembayaran sementara tidak dapat diperiksa. Coba lagi
            beberapa saat lagi.
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          {isPending && (
            <button
              type="button"
              data-testid="payment-result-refresh"
              disabled={checking}
              onClick={() => void refresh()}
              className="h-9 rounded-lg bg-accent px-4 text-[13px] font-medium text-white transition-colors duration-200 hover:bg-accent-hover disabled:opacity-50"
            >
              Cek status
            </button>
          )}
          {isFinished && (
            <Link
              to="/pricing"
              className="h-9 rounded-lg bg-accent px-4 text-[13px] font-medium leading-9 text-white transition-colors duration-200 hover:bg-accent-hover"
            >
              Coba lagi
            </Link>
          )}
          <Link
            to="/chat"
            className="h-9 rounded-lg border border-hairline px-4 text-[13px] font-medium leading-9 text-ink transition-colors duration-200 hover:bg-paper"
          >
            Kembali ke chat
          </Link>
        </div>
      </section>
    </MarketingLayout>
  )
}
