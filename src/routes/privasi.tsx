import { createFileRoute } from '@tanstack/react-router'
import { useEffect } from 'react'
import { AnalyticsConsentControls } from '@/components/analytics/AnalyticsConsentManager'
import { MarketingLayout } from '@/components/layout/MarketingLayout'
import { authClient } from '@/lib/auth/auth-client'
import { publicPageHead } from '@/lib/seo/public-pages'
import { getOptionalSession } from '@/server/functions/session'

export const Route = createFileRoute('/privasi')({
  head: () => publicPageHead('/privasi'),
  staleTime: 60_000,
  loader: async () => {
    const session = await getOptionalSession()
    return { session }
  },
  component: PrivacyPage,
})

function PrivacyPage() {
  const serverSession = Route.useLoaderData().session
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
      title="Kebijakan Privasi"
      subtitle="Kontrol dan informasi tentang analytics di ZonaLLM."
      align="left"
    >
      <div className="space-y-5 text-[14px] leading-relaxed text-graphite">
        <section>
          <h2 className="text-[18px] font-semibold text-ink">
            Analytics dan persetujuan
          </h2>
          <p className="mt-2">
            ZonaLLM menggunakan Google Analytics 4 untuk mengukur kunjungan,
            sumber rujukan, kategori perangkat dan browser, perkiraan wilayah,
            serta penggunaan fitur. Analytics hanya aktif setelah kamu memilih
            “Izinkan analytics”. Menolak atau menarik persetujuan tidak
            mengurangi fungsi aplikasi.
          </p>
        </section>
        <section>
          <h2 className="text-[18px] font-semibold text-ink">
            Data yang dikirim
          </h2>
          <p className="mt-2">
            Setelah persetujuan, ZonaLLM mengirim nama rute yang sudah
            disederhanakan dan event produk seperti pendaftaran, login, mulai
            chat, pemilihan model, Compare Mode, pemakaian web search, kunjungan
            harga, dan klik tindakan upgrade. Parameter URL dihapus. Google
            Analytics dapat menerima informasi teknis kunjungan yang diperlukan
            untuk metrik perangkat, browser, rujukan, dan perkiraan wilayah.
          </p>
          <p className="mt-2">
            ZonaLLM tidak mengirim nama, email, ID akun atau percakapan, prompt,
            jawaban AI, judul percakapan, file, nama file, kueri web search,
            token, API key, atau informasi pembayaran sebagai parameter
            analytics. Personalisasi iklan dinonaktifkan.
          </p>
        </section>
        <section>
          <h2 className="text-[18px] font-semibold text-ink">
            Mengubah pilihan
          </h2>
          <p className="mt-2">
            Pilihan disimpan di browser ini. Kamu dapat mengizinkan, menolak,
            atau menarik persetujuan kapan saja di bawah. Jika ditolak atau
            ditarik, ZonaLLM menghentikan event analytics berikutnya dan
            menghapus cookie analytics Google yang ada di browser ini. Setelah
            persetujuan diberikan, Google Analytics dapat memakai cookie
            analytics untuk mengukur kunjungan berulang. Menutup notifikasi
            tanpa memilih tidak mengubah status; notifikasi dapat muncul kembali
            pada sesi browser berikutnya selama pilihan belum ditetapkan.
          </p>
          <div className="mt-4">
            <AnalyticsConsentControls />
          </div>
        </section>
        <p>
          Untuk informasi tentang pemrosesan data oleh Google, baca{' '}
          <a
            href="https://policies.google.com/privacy"
            target="_blank"
            rel="noreferrer"
            className="text-notion-blue underline underline-offset-2"
          >
            Kebijakan Privasi Google
          </a>
          .
        </p>
      </div>
    </MarketingLayout>
  )
}
