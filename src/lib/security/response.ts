import { createHash } from 'node:crypto'
import { DESIGN_EDIT_BRIDGE_SCRIPT } from '../design/bridge-script'

export function securityHeaders(nonce: string, snapOrigin?: string): Headers {
  const bridgeHash = createHash('sha256')
    .update(DESIGN_EDIT_BRIDGE_SCRIPT)
    .digest('base64')
  const scripts = [
    "'self'",
    `'sha256-${bridgeHash}'`,
    `'nonce-${nonce}'`,
    snapOrigin,
  ]
    .filter(Boolean)
    .join(' ')
  return new Headers({
    'Content-Security-Policy': [
      "default-src 'self'",
      "worker-src 'self'",
      `script-src ${scripts} https://www.googletagmanager.com`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      `connect-src 'self'${snapOrigin ? ` ${snapOrigin}` : ''} https://www.googletagmanager.com https://www.google-analytics.com https://region1.google-analytics.com https://analytics.google.com`,
      `frame-src ${snapOrigin ?? "'none'"}`,
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; '),
    'Strict-Transport-Security': 'max-age=31536000',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  })
}

export function isTrustedApiRequest(request: Request, origin: string): boolean {
  const path = new URL(request.url).pathname
  if (
    !path.startsWith('/api/') ||
    ['GET', 'HEAD', 'OPTIONS'].includes(request.method) ||
    path.startsWith('/api/auth/') ||
    path === '/api/payments/midtrans/webhook'
  )
    return true
  const header = request.headers.get('origin')
  return header
    ? header === origin
    : request.headers.get('sec-fetch-site') === 'same-origin'
}
