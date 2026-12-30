import { Link, useLocation } from '@tanstack/react-router'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react'
import {
  ANALYTICS_CONSENT_KEY,
  type AnalyticsConsentChoice,
  disableAnalytics,
  enableAnalytics,
  parseAnalyticsConsent,
  trackPageView,
} from '@/lib/analytics/analytics'

type AnalyticsConsentContextValue = {
  choice: AnalyticsConsentChoice
  ready: boolean
  updateChoice: (choice: Exclude<AnalyticsConsentChoice, 'unset'>) => void
}

const AnalyticsConsentContext =
  createContext<AnalyticsConsentContextValue | null>(null)

export function useAnalyticsConsent() {
  const context = useContext(AnalyticsConsentContext)
  if (!context) throw new Error('Analytics consent context is unavailable')
  return context
}

export function AnalyticsConsentManager({ children }: { children: ReactNode }) {
  const pathname = useLocation({ select: (location) => location.pathname })
  const [choice, setChoice] = useState<AnalyticsConsentChoice>('unset')
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let savedChoice: AnalyticsConsentChoice = 'unset'
    try {
      savedChoice = parseAnalyticsConsent(
        window.localStorage.getItem(ANALYTICS_CONSENT_KEY),
      )
    } catch {
      savedChoice = 'unset'
    }
    setChoice(savedChoice)
    setReady(true)
  }, [])

  useEffect(() => {
    if (!ready) return
    if (choice === 'granted') {
      enableAnalytics()
    } else if (choice === 'denied') {
      disableAnalytics()
    }
  }, [choice, ready])

  useEffect(() => {
    if (ready && choice === 'granted') {
      trackPageView(pathname, window.location.origin, document.referrer)
    }
  }, [choice, pathname, ready])

  const updateChoice = useCallback(
    (nextChoice: Exclude<AnalyticsConsentChoice, 'unset'>) => {
      try {
        window.localStorage.setItem(ANALYTICS_CONSENT_KEY, nextChoice)
      } catch {
        setChoice(nextChoice)
      }
      if (nextChoice === 'denied') disableAnalytics()
      setChoice(nextChoice)
    },
    [],
  )

  const contextValue = { choice, ready, updateChoice }

  return (
    <AnalyticsConsentContext.Provider value={contextValue}>
      {children}
      {ready && choice === 'unset' && (
        <aside
          aria-label="Pilihan analytics"
          className="fixed inset-x-3 top-[calc(env(safe-area-inset-top)+3.75rem)] z-[70] mx-auto max-w-[520px] rounded-xl border border-hairline bg-pure-white p-3 text-left"
        >
          <p className="text-[13px] leading-relaxed text-ink">
            ZonaLLM memakai analytics untuk memahami penggunaan situs. Tag hanya
            dimuat setelah kamu mengizinkan.
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
            <Link
              to="/privasi"
              className="mr-auto rounded-md px-2 py-1 text-[12px] font-medium text-ink/70 underline underline-offset-2"
            >
              Detail privasi
            </Link>
            <button
              type="button"
              onClick={() => updateChoice('denied')}
              className="rounded-md px-3 py-1.5 text-[12px] font-medium text-ink/80"
            >
              Tolak
            </button>
            <button
              type="button"
              onClick={() => updateChoice('granted')}
              className="rounded-md bg-notion-blue px-3 py-1.5 text-[12px] font-medium text-pure-white"
            >
              Izinkan analytics
            </button>
          </div>
        </aside>
      )}
    </AnalyticsConsentContext.Provider>
  )
}

export function AnalyticsConsentControls() {
  const { choice, updateChoice } = useAnalyticsConsent()
  const status =
    choice === 'granted'
      ? 'Diizinkan'
      : choice === 'denied'
        ? 'Ditolak'
        : 'Belum dipilih'

  return (
    <section aria-label="Kontrol persetujuan analytics" className="mt-5">
      <p className="text-[13px] text-graphite">Status: {status}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => updateChoice('granted')}
          className="rounded-md bg-notion-blue px-3 py-2 text-[13px] font-medium text-pure-white"
        >
          Izinkan analytics
        </button>
        <button
          type="button"
          onClick={() => updateChoice('denied')}
          className="rounded-md border border-hairline px-3 py-2 text-[13px] font-medium text-ink"
        >
          Tolak atau tarik persetujuan
        </button>
      </div>
    </section>
  )
}
