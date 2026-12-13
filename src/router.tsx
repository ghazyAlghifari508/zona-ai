import { QueryClient } from '@tanstack/react-query'
import { createRouter } from '@tanstack/react-router'
import { createIsomorphicFn } from '@tanstack/react-start'
import { requestNonce } from './lib/security/nonce.server'
import { routeTree } from './routeTree.gen'

const getNonce = createIsomorphicFn()
  .server(() => requestNonce.getStore())
  .client(
    () =>
      document
        .querySelector('meta[property="csp-nonce"]')
        ?.getAttribute('content') ?? undefined,
  )

export function getRouter() {
  const queryClient = new QueryClient()
  const router = createRouter({
    routeTree,
    ssr: { nonce: getNonce() },
    context: { queryClient },
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 60_000,
    defaultStaleTime: 60_000,
    scrollRestoration: true,
  })
  return router
}
