/** Canonical display locale and timezone; every rendered date uses both so SSR and hydration agree. */
export const DISPLAY_LOCALE = 'id-ID'
export const DISPLAY_TIME_ZONE = 'Asia/Jakarta'

export const CONVERSATIONS_PAGE_SIZE = 20
export const CONVERSATIONS_MAX_PAGE_SIZE = 50
export const ADMIN_MODEL_PAGE_SIZES = [10, 20, 50] as const
export const ADMIN_MODEL_DEFAULT_PAGE_SIZE = 10
export const ADMIN_MODEL_MAX_PAGE = 100_000
export const ADMIN_MODEL_FILTER_MAX_LENGTH = 120
export const ADMIN_ACTIVITY_PAGE_SIZE = 5
export const ADMIN_MODEL_SEARCH_DEBOUNCE_MS = 250
export const CONVERSATION_TITLE_MAX_LENGTH = 100

export const COMPARE_MIN_MODELS = 2
export const COMPARE_MAX_MODELS = 4

export const MAX_ARTIFACT_MENTIONS = 4
export const ARTIFACT_TITLE_MAX_LENGTH = 200
export const MAX_ARTIFACT_VERSION_BYTES = 256 * 1024
export const MAX_ARTIFACT_MENTION_CONTEXT_BYTES =
  MAX_ARTIFACT_MENTIONS * MAX_ARTIFACT_VERSION_BYTES

function parsePositiveIntEnv(
  value: string | undefined,
  defaultValue: number,
): number {
  if (value === undefined || value === '') return defaultValue
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : defaultValue
}

export const MAX_FILE_SIZE_BYTES = parsePositiveIntEnv(
  process.env.MAX_FILE_SIZE_BYTES,
  10_485_760,
)

export const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/png',
  'image/jpeg',
  'image/webp',
] as const

const getEnv = (key: string) =>
  (process.env as Record<string, string | undefined>)[key]

export const EMBEDDING_DIMENSION = parsePositiveIntEnv(
  getEnv(['EMBEDDING', 'DIMENSION'].join('_')),
  1536,
)

export const TAVILY_MAX_RESULTS = parsePositiveIntEnv(
  getEnv(['TAVILY', 'MAX', 'RESULTS'].join('_')),
  5,
)

export const TAVILY_TIMEOUT_MS = parsePositiveIntEnv(
  getEnv(['TAVILY', 'TIMEOUT', 'MS'].join('_')),
  10000,
)

// Rate limiting (in-memory per-user/IP) — SECURITY.md §13
export const RATE_LIMIT_CHAT_PER_MINUTE = parsePositiveIntEnv(
  getEnv(['RATE_LIMIT', 'CHAT', 'PER', 'MINUTE'].join('_')),
  20,
)
export const RATE_LIMIT_COMPARE_PER_MINUTE = parsePositiveIntEnv(
  getEnv(['RATE_LIMIT', 'COMPARE', 'PER', 'MINUTE'].join('_')),
  20,
)
export const RATE_LIMIT_UPLOAD_PER_MINUTE = parsePositiveIntEnv(
  getEnv(['RATE_LIMIT', 'UPLOAD', 'PER', 'MINUTE'].join('_')),
  10,
)
export const RATE_LIMIT_SEARCH_PER_MINUTE = parsePositiveIntEnv(
  getEnv(['RATE_LIMIT', 'SEARCH', 'PER', 'MINUTE'].join('_')),
  30,
)
export const RATE_LIMIT_PRD_PER_MINUTE = parsePositiveIntEnv(
  getEnv(['RATE_LIMIT', 'PRD', 'PER', 'MINUTE'].join('_')),
  5,
)
export const RATE_LIMIT_AGENT_SKILL_PER_MINUTE = parsePositiveIntEnv(
  getEnv(['RATE_LIMIT', 'AGENT', 'SKILL', 'PER', 'MINUTE'].join('_')),
  5,
)
export const RATE_LIMIT_DESIGN_CANVAS_PER_MINUTE = parsePositiveIntEnv(
  getEnv(['RATE_LIMIT', 'DESIGN', 'CANVAS', 'PER', 'MINUTE'].join('_')),
  5,
)
export const RATE_LIMIT_DESIGN_LAYOUT_PER_MINUTE = parsePositiveIntEnv(
  getEnv(['RATE_LIMIT', 'DESIGN', 'LAYOUT', 'PER', 'MINUTE'].join('_')),
  60,
)
export const RATE_LIMIT_PAYMENT_PER_MINUTE = parsePositiveIntEnv(
  getEnv(['RATE_LIMIT', 'PAYMENT', 'PER', 'MINUTE'].join('_')),
  5,
)
export const RATE_LIMIT_PAYMENT_STATUS_PER_MINUTE = parsePositiveIntEnv(
  getEnv(['RATE_LIMIT', 'PAYMENT', 'STATUS', 'PER', 'MINUTE'].join('_')),
  30,
)
export const RATE_LIMIT_WINDOW_MS = 60_000

export const PAYMENT_ORDER_ID_PREFIX = 'zona-'
export const PAYMENT_ORDER_ID_MAX_LENGTH = 50
export const PAYMENT_RECONCILE_MAX_ROWS = 10
export const PAYMENT_POLL_INTERVAL_MS = 2500
export const PAYMENT_POLL_MAX_ATTEMPTS = 8
export const PAYMENT_CHECKOUT_TTL_MS = 30 * 60_000
