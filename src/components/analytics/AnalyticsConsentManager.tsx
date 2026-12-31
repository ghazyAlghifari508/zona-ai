import { useLocation } from '@tanstack/react-router'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react'
import { Button } from '@/components/ui/button'
import {
  type AnalyticsConsentChoice,
  disableAnalytics,
  enableAnalytics,
  trackPageView,
} from '@/lib/analytics/analytics'
import {
  type AnalyticsConsentDecision,
  clearAnalyticsConsentDismissal,
  dismissAnalyticsConsentForSession,
  readAnalyticsConsentDismissal,
  readStoredAnalyticsConsent,
  storeAnalyticsConsent,
} from '@/lib/analytics/consent'
import { AnalyticsConsentNotification } from './AnalyticsConsentNotification'

type AnalyticsConsentContextValue = {
  choice: AnalyticsConsentChoice
  ready: boolean
  updateChoice: (choice: AnalyticsConsentDecision) => void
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
  const [dismissed, setDismissed] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    setChoice(readStoredAnalyticsConsent())
    setDismissed(readAnalyticsConsentDismissal())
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

  const updateChoice = useCallback((nextChoice: AnalyticsConsentDecision) => {
    clearAnalyticsConsentDismissal()
    setDismissed(false)
    storeAnalyticsConsent(nextChoice)
    if (nextChoice === 'denied') disableAnalytics()
    setChoice(nextChoice)
  }, [])

  const dismiss = useCallback(() => {
    dismissAnalyticsConsentForSession()
    setDismissed(true)
  }, [])

  const allow = useCallback(() => updateChoice('granted'), [updateChoice])
  const decline = useCallback(() => updateChoice('denied'), [updateChoice])

  const contextValue = { choice, ready, updateChoice }

  return (
    <AnalyticsConsentContext.Provider value={contextValue}>
      {children}
      {ready && choice === 'unset' && !dismissed && (
        <AnalyticsConsentNotification
          key={pathname}
          onAllow={allow}
          onDecline={decline}
          onDismiss={dismiss}
        />
      )}
    </AnalyticsConsentContext.Provider>
  )
}

export function AnalyticsConsentControls() {
  const { choice, ready, updateChoice } = useAnalyticsConsent()
  const status = !ready
    ? 'Memuat…'
    : choice === 'granted'
      ? 'Diizinkan'
      : choice === 'denied'
        ? 'Ditolak'
        : 'Belum dipilih'

  return (
    <div data-testid="analytics-consent-controls">
      <p className="text-[13px] text-graphite">
        Status analytics:{' '}
        <span
          data-testid="analytics-consent-status"
          className="font-medium text-ink"
        >
          {status}
        </span>
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="default"
          onClick={() => updateChoice('granted')}
          data-testid="analytics-consent-controls-allow"
        >
          Izinkan analytics
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => updateChoice('denied')}
          data-testid="analytics-consent-controls-decline"
        >
          Tolak atau tarik persetujuan
        </Button>
      </div>
    </div>
  )
}
