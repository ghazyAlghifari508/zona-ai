import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ANALYTICS_CONSENT_KEY,
  enableAnalytics,
  getSafeAnalyticsPage,
  parseAnalyticsConsent,
  sanitizeAnalyticsPathname,
  trackAnalyticsEvent,
  trackPageView,
} from '../../src/lib/analytics/analytics'

afterEach(() => {
  vi.unstubAllEnvs()
  localStorage.removeItem(ANALYTICS_CONSENT_KEY)
  document.head.querySelectorAll('script[data-zona-ga]').forEach((script) => {
    script.remove()
  })
  Reflect.deleteProperty(window, 'dataLayer')
  Reflect.deleteProperty(window, 'gtag')
})

describe('analytics consent and page privacy', () => {
  it('accepts only explicit stored consent values', () => {
    expect(parseAnalyticsConsent('granted')).toBe('granted')
    expect(parseAnalyticsConsent('denied')).toBe('denied')
    expect(parseAnalyticsConsent(null)).toBe('unset')
    expect(parseAnalyticsConsent('unknown')).toBe('unset')
  })

  it('maps private route identifiers to fixed names and drops URL parameters', () => {
    expect(
      sanitizeAnalyticsPathname(
        '/chat/conversation-secret?title=private#message-secret',
      ),
    ).toBe('/chat/:conversationId')
    expect(
      sanitizeAnalyticsPathname('/payment/order-secret?email=private'),
    ).toBe('/payment/:orderId')
    expect(sanitizeAnalyticsPathname('/unknown/private-value')).toBe('/other')
  })

  it('keeps page locations and referrers free of query and private route data', () => {
    const page = getSafeAnalyticsPage(
      '/chat/conversation-secret?title=private',
      'https://zonallm.my.id',
      'https://zonallm.my.id/chat/previous-secret?prompt=private',
    )

    expect(page.pageLocation).toBe('https://zonallm.my.id/chat/:conversationId')
    expect(page.pageReferrer).toBe('https://zonallm.my.id/chat/:conversationId')
    expect(page.pageLocation).not.toContain('conversation-secret')
    expect(page.pageLocation).not.toContain('private')
    expect(page.pageReferrer).not.toContain('previous-secret')
    expect(page.pageReferrer).not.toContain('private')
  })

  it('keeps only the external referrer origin', () => {
    const page = getSafeAnalyticsPage(
      '/pricing',
      'https://zonallm.my.id',
      'https://search.example/results?query=private',
    )

    expect(page.pageReferrer).toBe('https://search.example/')
    expect(page.pageReferrer).not.toContain('private')
  })

  it('does not create an analytics tag or queue events before consent', () => {
    trackAnalyticsEvent('login')

    expect(
      document.querySelector('script[src*="googletagmanager.com"]'),
    ).toBeNull()
    expect(Reflect.get(window, 'dataLayer')).toBeUndefined()
  })

  it('does not initialize analytics when consent is denied', () => {
    vi.stubEnv('VITE_GA_MEASUREMENT_ID', 'G-TEST123')
    localStorage.setItem(ANALYTICS_CONSENT_KEY, 'denied')

    expect(enableAnalytics()).toBe(false)
    expect(
      document.querySelector('script[src*="googletagmanager.com"]'),
    ).toBeNull()
    expect(Reflect.get(window, 'dataLayer')).toBeUndefined()
  })

  it('initializes once after consent and queues sanitized page views', () => {
    vi.stubEnv('VITE_GA_MEASUREMENT_ID', 'G-TEST123')
    localStorage.setItem(ANALYTICS_CONSENT_KEY, 'granted')

    expect(enableAnalytics()).toBe(true)
    expect(enableAnalytics()).toBe(true)
    trackAnalyticsEvent('login')
    trackAnalyticsEvent('login')
    trackPageView(
      '/chat/conversation-secret',
      'https://zonallm.my.id',
      'https://zonallm.my.id/chat/previous-secret?prompt=private',
    )
    trackPageView(
      '/chat/conversation-secret',
      'https://zonallm.my.id',
      'https://zonallm.my.id/chat/previous-secret?prompt=private',
    )

    expect(document.querySelectorAll('script[data-zona-ga]')).toHaveLength(1)
    const queue = Reflect.get(window, 'dataLayer')
    expect(Array.isArray(queue)).toBe(true)
    if (!Array.isArray(queue)) return
    const entries: unknown[] = queue

    const pageViews = entries.filter(
      (entry) =>
        Array.isArray(entry) &&
        entry[0] === 'event' &&
        entry[1] === 'page_view',
    )
    const loginEvents = entries.filter(
      (entry) =>
        Array.isArray(entry) && entry[0] === 'event' && entry[1] === 'login',
    )
    expect(pageViews).toHaveLength(1)
    expect(loginEvents).toHaveLength(2)
    const firstPageView = pageViews[0]
    expect(Array.isArray(firstPageView)).toBe(true)
    if (!Array.isArray(firstPageView)) return
    expect(firstPageView[2]).toEqual({
      page_location: 'https://zonallm.my.id/chat/:conversationId',
      page_title: 'Chat',
      page_referrer: 'https://zonallm.my.id/chat/:conversationId',
    })
  })
})
