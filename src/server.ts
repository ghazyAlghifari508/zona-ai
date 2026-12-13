import handler, { createServerEntry } from '@tanstack/react-start/server-entry'
import { env } from './lib/env.server'
import { getSnapBaseUrl } from './lib/midtrans/client'
import { requestNonce } from './lib/security/nonce.server'
import { isTrustedApiRequest, securityHeaders } from './lib/security/response'
import { logServerFailure } from './lib/utils/server-log'

if (import.meta.env.PROD && env.NODE_ENV !== 'production') {
  logServerFailure('environment.initialization_failed', 'NODE_ENV')
  throw new Error('The production server requires NODE_ENV=production')
}

export default createServerEntry({
  async fetch(request, options) {
    if (env.NODE_ENV !== 'production') return handler.fetch(request, options)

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
