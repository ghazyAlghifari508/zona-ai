import type { QueryClient } from '@tanstack/react-query'
import { QueryClientProvider } from '@tanstack/react-query'
import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
  useRouter,
} from '@tanstack/react-router'
import { AnalyticsConsentManager } from '@/components/analytics/AnalyticsConsentManager'
import { ErrorView } from '@/components/layout/ErrorView'
import { NotFoundView } from '@/components/layout/NotFoundView'
import { NOINDEX } from '@/lib/seo/public-pages'
import '../styles/app.css'

export type RouterContext = { queryClient: QueryClient }

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    links: [
      {
        rel: 'icon',
        type: 'image/png',
        sizes: '96x96',
        href: '/favicon-96.png?v=2',
      },
      {
        rel: 'icon',
        type: 'image/png',
        sizes: '96x96',
        href: '/favicon-dark-96.png',
        media: '(prefers-color-scheme: dark)',
      },
      {
        rel: 'apple-touch-icon',
        sizes: '180x180',
        href: '/apple-touch-icon.png',
      },
    ],
    meta: [
      { name: 'robots', content: NOINDEX },
      { title: 'ZonaLLM — Ruang kerja AI multi-model' },
      {
        name: 'description',
        content:
          'ZonaLLM — workspace chat AI multi-model dengan Compare Mode, web search, dan RAG.',
      },
    ],
  }),
  component: Root,
  notFoundComponent: NotFoundView,
  errorComponent: ErrorView,
})

// Blocking theme bootstrap — keep the storage key in sync with
// src/lib/ui/theme.ts. Contains no HTML-special characters, so it is
// rendered as plain script children and still executes before first paint.
const THEME_BOOTSTRAP = `(function(){try{if(localStorage.getItem('zona-ai:theme')==='dark'){document.documentElement.classList.add('dark');document.documentElement.style.colorScheme='dark'}}catch(e){}})()`

function Root() {
  const { queryClient } = Route.useRouteContext()
  const nonce = useRouter().options.ssr?.nonce
  return (
    <html lang="id" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content"
        />
        {/* eslint-disable-next-line -- static string, no user content */}
        <script nonce={nonce}>{THEME_BOOTSTRAP}</script>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin=""
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
        <HeadContent />
      </head>
      <body>
        <QueryClientProvider client={queryClient}>
          <AnalyticsConsentManager>
            <Outlet />
          </AnalyticsConsentManager>
        </QueryClientProvider>
        <Scripts />
      </body>
    </html>
  )
}
