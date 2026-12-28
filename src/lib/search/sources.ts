import { z } from 'zod'

export type RawWebSourceInput = {
  id?: string | null
  url?: string | null
  title?: string | null
  snippet?: string | null
  content?: string | null
  score?: number | null
  position?: number | null
  faviconUrl?: string | null
  favicon?: string | null
  publishedDate?: string | null
  published_date?: string | null
}

export type NormalizedWebSource = {
  id: string
  url: string
  domain: string
  siteName: string
  title: string | null
  snippet: string | null
  position: number
  score?: number | null
  faviconUrl?: string | null
  publishedDate?: string | null
}

export const SEARCH_MAX_SOURCES = 20
export const SEARCH_MAX_TITLE_LENGTH = 300
export const SEARCH_MAX_SNIPPET_LENGTH = 500
export const SEARCH_MAX_QUERY_LENGTH = 500
export const SEARCH_MAX_DATE_LENGTH = 64

const PRIVATE_HOST_SUFFIXES = ['.local', '.internal', '.localhost', '.lan']
const VALID_HOSTNAME_RE =
  /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i

function isPrivateIpv4(host: string): boolean {
  const parts = host.split('.')
  if (parts.length !== 4) return false
  const nums = parts.map((part) => Number(part))
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
  const [a, b] = nums
  if (a === 10 || a === 127 || a === 0) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  return false
}

function isPrivateIpv6(host: string): boolean {
  if (!host.includes(':')) return false
  const normalized = host.toLowerCase()
  if (normalized === '::1' || normalized === '::') return true
  if (
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    normalized.startsWith('fe80')
  ) {
    return true
  }
  return false
}

export function isPublicHostname(hostname: string): boolean {
  const host = hostname
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
  if (!host) return false
  if (host === 'localhost' || host === '0.0.0.0' || host === '::1') return false
  if (PRIVATE_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return false
  }
  if (isPrivateIpv4(host) || isPrivateIpv6(host)) return false
  return VALID_HOSTNAME_RE.test(host)
}

export function safeWebUrl(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 2048) return null
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  if (!parsed.hostname) return null
  return parsed.href
}

export function safeHttpsPublicUrl(
  value: string | null | undefined,
): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > 2048) return null
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:') return null
  if (!isPublicHostname(parsed.hostname)) return null
  return parsed.href
}

export function extractDomain(url: string): string {
  try {
    const parsed = new URL(url)
    return parsed.hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return ''
  }
}

export function canonicalSourceKey(url: string): string {
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '')
    const path =
      parsed.pathname.length > 1
        ? parsed.pathname.replace(/\/+$/, '')
        : parsed.pathname
    return `${host}${path}${parsed.search}`
  } catch {
    return url.trim().toLowerCase()
  }
}

function stableSourceId(key: string, position: number): string {
  let hash = 2166136261
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return `src-${position}-${(hash >>> 0).toString(36)}`
}

function normalizeOptionalText(
  value: string | null | undefined,
  maxLength: number,
): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.replace(/\s+/g, ' ').trim()
  if (!trimmed) return null
  return trimmed.length > maxLength ? trimmed.slice(0, maxLength) : trimmed
}

export function safePublishedDate(
  value: string | null | undefined,
): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > SEARCH_MAX_DATE_LENGTH) return null
  return trimmed
}

export function getFaviconCandidates(source: {
  url: string
  domain?: string | null
  faviconUrl?: string | null
}): string[] {
  const candidates: string[] = []
  const verifiedFavicon = safeHttpsPublicUrl(source.faviconUrl)
  if (verifiedFavicon) {
    candidates.push(verifiedFavicon)
  }
  const rawDomain = (source.domain ?? extractDomain(source.url))
    .trim()
    .toLowerCase()
    .replace(/^www\./, '')
  if (isPublicHostname(rawDomain)) {
    const fallback = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(rawDomain)}&sz=32`
    if (!candidates.includes(fallback)) {
      candidates.push(fallback)
    }
  }
  return candidates
}

export function normalizeWebSources(
  raw: ReadonlyArray<RawWebSourceInput>,
  options: {
    maxResults?: number
    maxSnippetLength?: number
    preservePositions?: boolean
  } = {},
): NormalizedWebSource[] {
  const maxResults = options.maxResults ?? SEARCH_MAX_SOURCES
  const maxSnippetLength = options.maxSnippetLength ?? SEARCH_MAX_SNIPPET_LENGTH
  const preservePositions = options.preservePositions ?? false

  const prepared: Array<{
    item: RawWebSourceInput
    url: string
    key: string
    originalIndex: number
    positionHint: number
  }> = []

  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    if (!item || typeof item !== 'object') continue
    const url = safeWebUrl(item.url)
    if (!url) continue
    const domain = extractDomain(url)
    if (!domain) continue
    const positionHint =
      typeof item.position === 'number' &&
      Number.isInteger(item.position) &&
      item.position >= 0
        ? item.position
        : i
    prepared.push({
      item,
      url,
      key: canonicalSourceKey(url),
      originalIndex: i,
      positionHint,
    })
  }

  if (preservePositions) {
    prepared.sort(
      (a, b) =>
        a.positionHint - b.positionHint || a.originalIndex - b.originalIndex,
    )
  }

  const seen = new Set<string>()
  const result: NormalizedWebSource[] = []

  for (const entry of prepared) {
    if (seen.has(entry.key)) continue
    seen.add(entry.key)

    const { item, url, key, positionHint } = entry
    const domain = extractDomain(url)
    const position = preservePositions ? positionHint : result.length
    const title = normalizeOptionalText(item.title, SEARCH_MAX_TITLE_LENGTH)
    const snippet = normalizeOptionalText(
      item.snippet ?? item.content,
      maxSnippetLength,
    )
    const faviconUrl = safeHttpsPublicUrl(item.faviconUrl ?? item.favicon)
    const publishedDate = safePublishedDate(
      item.publishedDate ?? item.published_date,
    )
    const score =
      typeof item.score === 'number' && Number.isFinite(item.score)
        ? item.score
        : null
    const id =
      typeof item.id === 'string' && item.id.trim().length > 0
        ? item.id.trim().slice(0, 128)
        : stableSourceId(key, position)

    result.push({
      id,
      url,
      domain,
      siteName: domain,
      title,
      snippet,
      position,
      ...(score !== null ? { score } : {}),
      ...(faviconUrl ? { faviconUrl } : {}),
      ...(publishedDate ? { publishedDate } : {}),
    })

    if (result.length >= maxResults) break
  }

  return result
}

export function buildSourceCitationMap(
  sources: ReadonlyArray<NormalizedWebSource>,
): Map<number, NormalizedWebSource> {
  const map = new Map<number, NormalizedWebSource>()
  for (const source of sources) {
    const number = source.position + 1
    if (number >= 1 && !map.has(number)) {
      map.set(number, source)
    }
  }
  return map
}

export const normalizedWebSourceSchema = z.object({
  id: z.string().min(1).max(128),
  url: z
    .string()
    .min(1)
    .max(2048)
    .refine((value) => safeWebUrl(value) !== null, {
      message: 'Invalid web source URL',
    }),
  domain: z.string().min(1).max(255),
  siteName: z.string().min(1).max(255),
  title: z.string().max(SEARCH_MAX_TITLE_LENGTH).nullable(),
  snippet: z.string().max(SEARCH_MAX_SNIPPET_LENGTH).nullable(),
  position: z.number().int().min(0),
  score: z.number().finite().nullable().optional(),
  faviconUrl: z.string().max(2048).nullable().optional(),
  publishedDate: z.string().max(SEARCH_MAX_DATE_LENGTH).nullable().optional(),
})
