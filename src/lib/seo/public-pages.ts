export const SITE_ORIGIN = 'https://zonallm.my.id'
export const SITE_NAME = 'ZonaLLM'
export const NOINDEX = 'noindex, nofollow'

export const PUBLIC_PAGES = {
  '/': {
    title: 'ZonaLLM — Chat AI & Platform Multi-Model Indonesia',
    description:
      'Akses berbagai model AI dalam satu platform. Bandingkan jawaban AI, lakukan riset dengan pencarian web, coding, dan eksplorasi visualisasi interaktif bersama ZonaLLM.',
  },
  '/pricing': {
    title: 'Harga & Paket — ZonaLLM',
    description:
      'Kenali paket Free, Pro, dan Ultra, kredit, serta akses model AI yang tersedia di ZonaLLM.',
  },
  '/faq': {
    title: 'FAQ — ZonaLLM',
    description:
      'Temukan jawaban mengenai model AI, kredit, paket, dan cara menggunakan ZonaLLM.',
  },
  '/bantuan': {
    title: 'Bantuan — ZonaLLM',
    description:
      'Temukan panduan penggunaan ZonaLLM dan bantuan untuk mengatasi kendala penggunaan aplikasi.',
  },
  '/privasi': {
    title: 'Kebijakan Privasi — ZonaLLM',
    description:
      'Pelajari data analytics yang digunakan ZonaLLM serta cara mengizinkan, menolak, atau menarik persetujuan.',
  },
} as const

export type PublicPath = keyof typeof PUBLIC_PAGES

export function isPublicPath(path: string): path is PublicPath {
  return Object.hasOwn(PUBLIC_PAGES, path)
}

export function publicPageHead(path: PublicPath) {
  const { title, description } = PUBLIC_PAGES[path]
  const url = SITE_ORIGIN + path
  const image = `${SITE_ORIGIN}/social-preview.png`
  return {
    links: [{ rel: 'canonical', href: url }],
    meta: [
      { title },
      { name: 'description', content: description },
      { name: 'robots', content: 'index, follow' },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:url', content: url },
      { property: 'og:site_name', content: SITE_NAME },
      { property: 'og:type', content: 'website' },
      { property: 'og:image', content: image },
      {
        property: 'og:image:alt',
        content: 'ZonaLLM — Chat AI & platform multi-model',
      },
      { property: 'og:image:width', content: '1200' },
      { property: 'og:image:height', content: '630' },
      { property: 'og:locale', content: 'id_ID' },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:title', content: title },
      { name: 'twitter:description', content: description },
      { name: 'twitter:image', content: image },
      { name: 'twitter:image:alt', content: SITE_NAME },
    ],
  }
}

export const homeStructuredData = JSON.stringify({
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebSite',
      '@id': `${SITE_ORIGIN}/#website`,
      name: SITE_NAME,
      alternateName: 'zonallm.my.id',
      url: `${SITE_ORIGIN}/`,
    },
    {
      '@type': 'WebApplication',
      name: SITE_NAME,
      url: `${SITE_ORIGIN}/`,
      description: PUBLIC_PAGES['/'].description,
      image: `${SITE_ORIGIN}/favicon-96.png`,
      applicationCategory: 'ProductivityApplication',
      operatingSystem: 'Web browser',
      inLanguage: 'id',
    },
  ],
}).replace(/</g, '\\u003c')
