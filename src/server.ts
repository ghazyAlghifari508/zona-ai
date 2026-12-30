import handler, { createServerEntry } from '@tanstack/react-start/server-entry'
import { env } from './lib/env.server'
import { getSnapBaseUrl } from './lib/midtrans/client'
import { requestNonce } from './lib/security/nonce.server'
import { isTrustedApiRequest, securityHeaders } from './lib/security/response'
import { applyIndexingPolicy, crawlerDocument } from './lib/seo/crawlers'
import { SITE_ORIGIN } from './lib/seo/public-pages'
import { logServerFailure } from './lib/utils/server-log'

if (import.meta.env.PROD && env.NODE_ENV !== 'production') {
  logServerFailure('environment.initialization_failed', 'NODE_ENV')
  throw new Error('The production server requires NODE_ENV=production')
}

export default createServerEntry({
  async fetch(request, options) {
    const production = env.NODE_ENV === 'production'
    const indexable = production && new URL(env.APP_URL).origin === SITE_ORIGIN
    const document = crawlerDocument(request, indexable)
    if (document) return document
    if (!production) {
      const response = await handler.fetch(request, options)
      const headers = new Headers(response.headers)
      applyIndexingPolicy(headers, request, response.status, false)
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      })
    }

    const nonce = Buffer.from(
      crypto.getRandomValues(new Uint8Array(18)),
    ).toString('base64')
    let response: Response
    try {
      response = isTrustedApiRequest(request, new URL(env.APP_URL).origin)
        ? await requestNonce.run(nonce, () => handler.fetch(request, options))
        : Response.json({ status: 'forbidden' }, { status: 403 })
    } catch {
      logServerFailure('http.request_failed')
      response = Response.json({ status: 'error' }, { status: 500 })
    }
    const headers = new Headers(response.headers)
    applyIndexingPolicy(headers, request, response.status, indexable)
    const snapOrigin =
      env.PAYMENTS_ENABLED === 'true'
        ? getSnapBaseUrl(env.MIDTRANS_IS_PRODUCTION === 'true')
        : undefined
    for (const [name, value] of securityHeaders(nonce, snapOrigin))
      headers.set(name, value)
    if (headers.get('content-type')?.includes('text/html')) {
      headers.set('Cache-Control', 'private, no-store')
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  },
})
