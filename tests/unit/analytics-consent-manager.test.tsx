import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ANALYTICS_CONSENT_KEY,
  disableAnalytics,
  trackAnalyticsEvent,
  trackPageView,
} from '../../src/lib/analytics/analytics'
import {
  ANALYTICS_CONSENT_DISMISS_KEY,
  readStoredAnalyticsConsent,
} from '../../src/lib/analytics/consent'
import {
  AnalyticsConsentControls,
  AnalyticsConsentManager,
} from '../../src/components/analytics/AnalyticsConsentManager'

const router = vi.hoisted(() => ({ pathname: '/' }))

vi.mock('@tanstack/react-router', () => ({
  useLocation: (options: {
    select: (location: { pathname: string }) => string
  }) => options.select({ pathname: router.pathname }),
  Link: ({
    to,
    children,
    ...props
  }: {
    to: string
    children: React.ReactNode
  }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}))

let measurementId = 'G-PHASE2TEST0'
let measurementCounter = 0

function rect({
  top,
  right,
  width,
  height,
}: {
  top: number
  right: number
  width: number
  height: number
}): DOMRect {
  return {
    x: right - width,
    y: top,
    top,
    right,
    bottom: top + height,
    left: right - width,
    width,
    height,
    toJSON: () => ({}),
  }
}

function renderManager() {
  return render(
    <AnalyticsConsentManager>
      <div />
    </AnalyticsConsentManager>,
  )
}

function trackedEvents(): unknown[][] {
  const queue = Reflect.get(window, 'dataLayer')
  if (!Array.isArray(queue)) return []
  return queue.filter((entry): entry is unknown[] => Array.isArray(entry))
}

function analyticsScripts(): NodeListOf<HTMLScriptElement> {
  return document.querySelectorAll('script[data-zona-ga]')
}

beforeEach(() => {
  router.pathname = '/'
  localStorage.clear()
  sessionStorage.clear()
  measurementCounter += 1
  measurementId = `G-PHASE2TEST${measurementCounter}`
  vi.stubEnv('VITE_GA_MEASUREMENT_ID', measurementId)
})

afterEach(() => {
  disableAnalytics()
  cleanup()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  localStorage.clear()
  sessionStorage.clear()
  document.head
    .querySelectorAll('script[data-zona-ga]')
    .forEach((script) => script.remove())
  Reflect.deleteProperty(window, 'dataLayer')
  Reflect.deleteProperty(window, 'gtag')
  document
    .querySelectorAll('[data-analytics-consent-anchor]')
    .forEach((anchor) => anchor.remove())
})

describe('AnalyticsConsentManager', () => {
  it('renders a persistent composer-safe notification while consent is unset', async () => {
    renderManager()

    const notification = await screen.findByTestId(
      'analytics-consent-notification',
    )
    expect(notification.getAttribute('data-placement')).toBe('viewport')
    expect(
      screen.getByRole('button', { name: 'Izinkan analytics' }),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Tolak' })).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Tutup notifikasi analytics' }),
    ).toBeTruthy()
    expect(document.querySelector('[aria-modal="true"]')).toBeNull()
    expect(analyticsScripts()).toHaveLength(0)
    expect(Reflect.get(window, 'dataLayer')).toBeUndefined()
  })

  it('persists explicit acceptance and initializes GA4 once', async () => {
    const view = renderManager()
    fireEvent.click(await screen.findByTestId('analytics-consent-allow'))

    expect(readStoredAnalyticsConsent()).toBe('granted')
    expect(screen.queryByTestId('analytics-consent-notification')).toBeNull()
    expect(analyticsScripts()).toHaveLength(1)
    expect(
      trackedEvents().filter(
        (entry) => entry[0] === 'config' && entry[1] === measurementId,
      ),
    ).toHaveLength(1)

    view.rerender(
      <AnalyticsConsentManager>
        <div />
      </AnalyticsConsentManager>,
    )
    await waitFor(() => expect(analyticsScripts()).toHaveLength(1))
    expect(
      trackedEvents().filter(
        (entry) => entry[0] === 'config' && entry[1] === measurementId,
      ),
    ).toHaveLength(1)
  })

  it('persists rejection without loading GA4 or tracking events', async () => {
    renderManager()
    fireEvent.click(await screen.findByTestId('analytics-consent-decline'))

    expect(readStoredAnalyticsConsent()).toBe('denied')
    expect(screen.queryByTestId('analytics-consent-notification')).toBeNull()
    expect(analyticsScripts()).toHaveLength(0)
    expect(Reflect.get(window, 'dataLayer')).toBeUndefined()
  })

  it('treats dismissal as presentation only and keeps it for the session', async () => {
    const view = renderManager()
    fireEvent.click(await screen.findByTestId('analytics-consent-dismiss'))

    expect(screen.queryByTestId('analytics-consent-notification')).toBeNull()
    expect(sessionStorage.getItem(ANALYTICS_CONSENT_DISMISS_KEY)).toBe(
      'dismissed',
    )
    expect(localStorage.getItem(ANALYTICS_CONSENT_KEY)).toBeNull()
    expect(readStoredAnalyticsConsent()).toBe('unset')
    expect(analyticsScripts()).toHaveLength(0)

    router.pathname = '/chat/example'
    view.rerender(
      <AnalyticsConsentManager>
        <div />
      </AnalyticsConsentManager>,
    )
    expect(screen.queryByTestId('analytics-consent-notification')).toBeNull()

    view.unmount()
    renderManager()
    await act(async () => {
      await Promise.resolve()
    })
    expect(screen.queryByTestId('analytics-consent-notification')).toBeNull()
    expect(readStoredAnalyticsConsent()).toBe('unset')
  })

  it('does not auto-dismiss the consent decision', async () => {
    renderManager()
    await screen.findByTestId('analytics-consent-notification')

    vi.useFakeTimers()
    act(() => {
      vi.advanceTimersByTime(10 * 60 * 1000)
    })
    expect(screen.getByTestId('analytics-consent-notification')).toBeTruthy()
    vi.useRealTimers()
  })

  it('restores persisted consent and tracks navigation without prompting', async () => {
    localStorage.setItem(ANALYTICS_CONSENT_KEY, 'granted')
    const view = renderManager()

    await waitFor(() => expect(analyticsScripts()).toHaveLength(1))
    expect(screen.queryByTestId('analytics-consent-notification')).toBeNull()

    const pageViewsBefore = trackedEvents().filter(
      (entry) => entry[0] === 'event' && entry[1] === 'page_view',
    ).length
    router.pathname = '/pricing'
    view.rerender(
      <AnalyticsConsentManager>
        <div />
      </AnalyticsConsentManager>,
    )
    await waitFor(() => {
      const pageViews = trackedEvents().filter(
        (entry) => entry[0] === 'event' && entry[1] === 'page_view',
      )
      expect(pageViews.length).toBeGreaterThan(pageViewsBefore)
    })
    expect(screen.queryByTestId('analytics-consent-notification')).toBeNull()
  })

  it('stops later tracking after withdrawal and can re-enable without a second tag', async () => {
    localStorage.setItem(ANALYTICS_CONSENT_KEY, 'granted')
    render(
      <AnalyticsConsentManager>
        <AnalyticsConsentControls />
      </AnalyticsConsentManager>,
    )
    await waitFor(() => expect(analyticsScripts()).toHaveLength(1))
    expect(
      screen.getByTestId('analytics-consent-status').textContent,
    ).toContain('Diizinkan')

    fireEvent.click(
      screen.getByTestId('analytics-consent-controls-decline'),
    )
    expect(readStoredAnalyticsConsent()).toBe('denied')
    expect(Reflect.get(window, `ga-disable-${measurementId}`)).toBe(true)
    expect(
      screen.getByTestId('analytics-consent-status').textContent,
    ).toContain('Ditolak')

    const queuedBefore = trackedEvents().length
    trackPageView('/pricing', 'https://zonallm.my.id', '')
    trackAnalyticsEvent('view_pricing')
    expect(trackedEvents()).toHaveLength(queuedBefore)

    fireEvent.click(screen.getByTestId('analytics-consent-controls-allow'))
    expect(readStoredAnalyticsConsent()).toBe('granted')
    expect(Reflect.get(window, `ga-disable-${measurementId}`)).toBe(false)
    expect(analyticsScripts()).toHaveLength(1)
    expect(
      screen.getByTestId('analytics-consent-status').textContent,
    ).toContain('Diizinkan')
  })

  it('keeps acceptance and rejection equally reachable for repeated changes', async () => {
    render(<AnalyticsConsentControls />, {
      wrapper: ({ children }) => (
        <AnalyticsConsentManager>{children}</AnalyticsConsentManager>
      ),
    })

    await waitFor(() => {
      expect(
        screen.getByTestId('analytics-consent-status').textContent,
      ).toContain('Belum dipilih')
    })
    fireEvent.click(screen.getByTestId('analytics-consent-controls-decline'))
    expect(readStoredAnalyticsConsent()).toBe('denied')
    fireEvent.click(screen.getByTestId('analytics-consent-controls-allow'))
    expect(readStoredAnalyticsConsent()).toBe('granted')
    fireEvent.click(screen.getByTestId('analytics-consent-controls-decline'))
    expect(readStoredAnalyticsConsent()).toBe('denied')
    await waitFor(() => expect(analyticsScripts()).toHaveLength(1))
  })

  it('anchors above the composer and follows its height changes', async () => {
    const anchor = document.createElement('div')
    anchor.setAttribute('data-analytics-consent-anchor', '')
    document.body.append(anchor)
    const spy = vi
      .spyOn(anchor, 'getBoundingClientRect')
      .mockReturnValue(rect({ top: 600, right: 1000, width: 900, height: 120 }))

    renderManager()
    const notification = await screen.findByTestId(
      'analytics-consent-notification',
    )
    expect(notification.getAttribute('data-placement')).toBe('composer')
    expect(notification.style.bottom).toBe('176px')
    expect(notification.style.right).toBe('24px')
    expect(notification.style.maxWidth).toBe('360px')

    spy.mockReturnValue(
      rect({ top: 460, right: 940, width: 800, height: 280 }),
    )
    act(() => {
      window.dispatchEvent(new Event('resize'))
    })
    await waitFor(() => {
      expect(notification.style.bottom).toBe('316px')
      expect(notification.style.right).toBe('84px')
    })
  })

  it('stays out of the workspace pane and returns when the composer reappears', async () => {
    const anchor = document.createElement('div')
    anchor.setAttribute('data-analytics-consent-anchor', '')
    document.body.append(anchor)
    const spy = vi
      .spyOn(anchor, 'getBoundingClientRect')
      .mockReturnValue(rect({ top: 0, right: 0, width: 0, height: 0 }))

    render(
      <AnalyticsConsentManager>
        <AnalyticsConsentControls />
      </AnalyticsConsentManager>,
    )
    await waitFor(() => {
      expect(
        screen.getByTestId('analytics-consent-status').textContent,
      ).toContain('Belum dipilih')
    })
    expect(screen.queryByTestId('analytics-consent-notification')).toBeNull()

    spy.mockReturnValue(
      rect({ top: 620, right: 1000, width: 900, height: 100 }),
    )
    act(() => {
      window.dispatchEvent(new Event('resize'))
    })
    const notification = await screen.findByTestId(
      'analytics-consent-notification',
    )
    expect(notification.getAttribute('data-placement')).toBe('composer')

    fireEvent.click(screen.getByTestId('analytics-consent-controls-allow'))
    expect(readStoredAnalyticsConsent()).toBe('granted')
    await waitFor(() => expect(analyticsScripts()).toHaveLength(1))
  })
})
