import {
  isPublicPath,
  NOINDEX,
  PUBLIC_PAGES,
  SITE_ORIGIN,
} from './public-pages'

export function crawlerDocument(request: Request, indexable: boolean) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null
  const { pathname } = new URL(request.url)
  const robots = pathname === '/robots.txt'
  if (!robots && pathname !== '/sitemap.xml') return null

  const body = robots
    ? indexable
      ? `User-agent: *\nAllow: /\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`
      : 'User-agent: *\nDisallow: /\n'
    : '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      (indexable
        ? Object.keys(PUBLIC_PAGES)
            .map((path) => `<url><loc>${SITE_ORIGIN}${path}</loc></url>`)
            .join('')
        : '') +
      '</urlset>\n'

  return new Response(request.method === 'HEAD' ? null : body, {
    headers: {
      'Content-Type': robots
        ? 'text/plain; charset=utf-8'
        : 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
    },
  })
}

export function applyIndexingPolicy(
  headers: Headers,
  request: Request,
  status: number,
  indexable: boolean,
) {
  const path = new URL(request.url).pathname
  if (
    !indexable ||
    status >= 400 ||
    (!isPublicPath(path.replace(/\/$/, '') || '/') &&
      !path.startsWith('/assets/') &&
      ![
        '/favicon.ico',
        '/favicon-96.png',
        '/favicon-dark-96.png',
        '/apple-touch-icon.png',
        '/social-preview.png',
      ].includes(path) &&
      path !== '/robots.txt' &&
      path !== '/sitemap.xml')
  ) {
    headers.set('X-Robots-Tag', NOINDEX)
  }
}
