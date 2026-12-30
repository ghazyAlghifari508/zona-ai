import { isPublicPath, PUBLIC_PAGES } from '../seo/public-pages'

export const ANALYTICS_CONSENT_KEY = 'zona-ai:analytics-consent:v1'

export type AnalyticsConsentChoice = 'unset' | 'granted' | 'denied'

export type AnalyticsEvent =
  | 'sign_up'
  | 'login'
  | 'chat_started'
  | 'model_selected'
  | 'compare_started'
  | 'web_search_used'
  | 'view_pricing'
  | 'upgrade_clicked'

export type SafeAnalyticsPage = {
  path: string
  pageLocation: string
  pageTitle: string
  pageReferrer: string
}

type AnalyticsWindow = Window & {
  dataLayer?: unknown[][]
  gtag?: (...args: unknown[]) => void
}

const EVENT_NAMES = new Set<AnalyticsEvent>([
  'sign_up',
  'login',
  'chat_started',
  'model_selected',
  'compare_started',
  'web_search_used',
  'view_pricing',
  'upgrade_clicked',
])

const PRIVATE_ROUTE_TITLES: Record<string, string> = {
  '/chat': 'Chat',
  '/chat/:conversationId': 'Chat',
  '/settings': 'Pengaturan',
  '/payment/:orderId': 'Pembayaran',
  '/admin': 'Administrasi',
  '/auth/sign-in': 'Masuk',
  '/auth/sign-up': 'Daftar',
  '/auth/complete': 'Autentikasi',
  '/banned': 'Akses dibatasi',
  '/feedback': 'Umpan balik',
  '/404': 'Halaman tidak ditemukan',
  '/other': 'ZonaLLM',
}

let activeMeasurementId: string | null = null
let lastRouteKey: string | null = null
let previousPageLocation: string | null = null
let authenticationResultTracked = false
const initializedMeasurementIds = new Set<string>()

export function parseAnalyticsConsent(
  value: string | null,
): AnalyticsConsentChoice {
  if (value === 'granted' || value === 'denied') return value
  return 'unset'
}

export function sanitizeAnalyticsPathname(pathname: string): string {
  const pathnameOnly = pathname.split(/[?#]/, 1)[0] || '/'
  const normalized =
    pathnameOnly === '/' ? '/' : pathnameOnly.replace(/\/+$/, '')

  if (isPublicPath(normalized)) return normalized
  if (normalized === '/chat') return '/chat'
  if (normalized.startsWith('/chat/')) return '/chat/:conversationId'
  if (normalized === '/payment' || normalized.startsWith('/payment/'))
    return '/payment/:orderId'
  if (normalized === '/admin' || normalized.startsWith('/admin/'))
    return '/admin'
  if (Object.hasOwn(PRIVATE_ROUTE_TITLES, normalized)) return normalized
  return '/other'
}

function sanitizeReferrer(referrer: string, siteOrigin: string): string {
  if (!referrer) return ''
  try {
    const url = new URL(referrer)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    const safePath =
      url.origin === siteOrigin ? sanitizeAnalyticsPathname(url.pathname) : '/'
    return `${url.origin}${safePath}`
  } catch {
    return ''
  }
}

export function getSafeAnalyticsPage(
  pathname: string,
  origin: string,
  referrer: string,
): SafeAnalyticsPage {
  const siteOrigin = new URL(origin).origin
  const path = sanitizeAnalyticsPathname(pathname)
  const pageTitle = isPublicPath(path)
    ? PUBLIC_PAGES[path].title
    : (PRIVATE_ROUTE_TITLES[path] ?? 'ZonaLLM')

  return {
    path,
    pageLocation: `${siteOrigin}${path}`,
    pageTitle,
    pageReferrer: sanitizeReferrer(referrer, siteOrigin),
  }
}

function getBrowserWindow(): AnalyticsWindow | null {
  if (typeof window === 'undefined') return null
  return window as AnalyticsWindow
}

function getMeasurementId(): string | null {
  const value = import.meta.env.VITE_GA_MEASUREMENT_ID
  return typeof value === 'string' && /^G-[A-Z0-9]+$/.test(value) ? value : null
}

function savedConsentIsGranted(target: AnalyticsWindow): boolean {
  try {
    return target.localStorage.getItem(ANALYTICS_CONSENT_KEY) === 'granted'
  } catch {
    return false
  }
}

function initializeAnalytics(): boolean {
  const target = getBrowserWindow()
  const measurementId = getMeasurementId()
  if (!target || !measurementId || !savedConsentIsGranted(target)) return false

  const disableKey = `ga-disable-${measurementId}`
  Reflect.set(target, disableKey, false)
  target.dataLayer ??= []
  target.gtag ??= (...args: unknown[]) => {
    target.dataLayer?.push(args)
  }

  const gtag = target.gtag
  if (!gtag) return false

  activeMeasurementId = measurementId
  if (initializedMeasurementIds.has(measurementId)) {
    gtag('consent', 'update', {
      analytics_storage: 'granted',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
    })
    return true
  }

  gtag('consent', 'default', {
    analytics_storage: 'denied',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
  })
  gtag('consent', 'update', {
    analytics_storage: 'granted',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
  })
  gtag('js', new Date())
  gtag('config', measurementId, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    ...(import.meta.env.VITE_GA_DEBUG_MODE === 'true'
      ? { debug_mode: true }
      : {}),
  })

  const scriptSelector = `script[data-zona-ga="${measurementId}"]`
  if (!target.document.querySelector(scriptSelector)) {
    const script = target.document.createElement('script')
    script.async = true
    script.dataset.zonaGa = measurementId
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`
    target.document.head.append(script)
  }

  initializedMeasurementIds.add(measurementId)
  return true
}

export function enableAnalytics(): boolean {
  try {
    return initializeAnalytics()
  } catch {
    return false
  }
}

export function disableAnalytics(): void {
  const target = getBrowserWindow()
  if (!target) return

  const measurementId = activeMeasurementId
  if (measurementId) Reflect.set(target, `ga-disable-${measurementId}`, true)
  activeMeasurementId = null
  lastRouteKey = null
  previousPageLocation = null

  try {
    if (measurementId) {
      target.gtag?.('consent', 'update', {
        analytics_storage: 'denied',
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
      })
    }
    const cookieNames = target.document.cookie
      .split(';')
      .map((cookie) => cookie.split('=', 1)[0]?.trim() ?? '')
      .filter((name) => name === '_ga' || name.startsWith('_ga_'))
    for (const name of cookieNames) {
      target.document.cookie = `${name}=; Max-Age=0; path=/; SameSite=Lax`
      target.document.cookie = `${name}=; Max-Age=0; path=/; domain=.${target.location.hostname}; SameSite=Lax`
    }
  } catch {
    return
  }
}

export function trackAnalyticsEvent(event: AnalyticsEvent): void {
  const target = getBrowserWindow()
  if (!target || !EVENT_NAMES.has(event)) return
  if (!activeMeasurementId && savedConsentIsGranted(target)) {
    enableAnalytics()
  }
  if (!activeMeasurementId) return

  try {
    target.gtag?.('event', event)
  } catch {
    return
  }
}

export function trackAuthenticationResult(
  event: Extract<AnalyticsEvent, 'sign_up' | 'login'>,
): void {
  if (authenticationResultTracked) return
  authenticationResultTracked = true
  trackAnalyticsEvent(event)
}

export function trackPageView(
  pathname: string,
  origin: string,
  documentReferrer: string,
): void {
  const target = getBrowserWindow()
  if (!target) return
  if (!activeMeasurementId && savedConsentIsGranted(target)) {
    enableAnalytics()
  }
  if (!activeMeasurementId) return
  if (lastRouteKey === pathname) return

  const page = getSafeAnalyticsPage(
    pathname,
    origin,
    previousPageLocation ?? documentReferrer,
  )
  const pageParameters = {
    page_location: page.pageLocation,
    page_title: page.pageTitle,
    page_referrer: page.pageReferrer,
  }

  try {
    target.gtag?.('set', pageParameters)
    target.gtag?.('event', 'page_view', pageParameters)
    if (page.path === '/pricing') trackAnalyticsEvent('view_pricing')
    lastRouteKey = pathname
    previousPageLocation = page.pageLocation
  } catch {
    return
  }
}
