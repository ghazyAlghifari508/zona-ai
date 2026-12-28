import { z } from 'zod'
import {
  type NormalizedWebSource,
  normalizedWebSourceSchema,
  normalizeWebSources,
  SEARCH_MAX_QUERY_LENGTH,
  SEARCH_MAX_SOURCES,
} from './sources'

export type WebSearchScope = 'single' | 'shared'

export type WebSearchPhase =
  | 'idle'
  | 'searching'
  | 'found'
  | 'generating'
  | 'completed'
  | 'empty'
  | 'failed'
  | 'cancelled'

export type WebSearchFailureReason = 'timeout' | 'unavailable'

export type WebSearchActivityState = {
  phase: WebSearchPhase
  scope: WebSearchScope
  query: string | null
  sources: NormalizedWebSource[]
  resultCount: number
  errorReason: WebSearchFailureReason | null
  errorMessage: string | null
}

export const WEB_SEARCH_ERROR_MESSAGES: Record<WebSearchFailureReason, string> =
  {
    timeout: 'Pencarian web melebihi batas waktu. Melanjutkan tanpa hasil web.',
    unavailable: 'Pencarian web tidak tersedia. Melanjutkan tanpa hasil web.',
  }

export const webSearchStatusEventSchema = z.discriminatedUnion('phase', [
  z.object({
    type: z.literal('search-status'),
    phase: z.literal('started'),
    scope: z.enum(['single', 'shared']),
    query: z.string().min(1).max(SEARCH_MAX_QUERY_LENGTH),
  }),
  z.object({
    type: z.literal('search-status'),
    phase: z.literal('completed'),
    scope: z.enum(['single', 'shared']),
    query: z.string().min(1).max(SEARCH_MAX_QUERY_LENGTH).nullable().optional(),
    resultCount: z.number().int().min(0).max(SEARCH_MAX_SOURCES),
    sources: z.array(normalizedWebSourceSchema).max(SEARCH_MAX_SOURCES),
  }),
  z.object({
    type: z.literal('search-status'),
    phase: z.literal('empty'),
    scope: z.enum(['single', 'shared']),
    query: z.string().min(1).max(SEARCH_MAX_QUERY_LENGTH).nullable().optional(),
  }),
  z.object({
    type: z.literal('search-status'),
    phase: z.literal('failed'),
    scope: z.enum(['single', 'shared']),
    reason: z.enum(['timeout', 'unavailable']),
    message: z.string().min(1).max(240),
  }),
  z.object({
    type: z.literal('search-status'),
    phase: z.literal('cancelled'),
    scope: z.enum(['single', 'shared']),
  }),
])

export type WebSearchStatusEvent = z.infer<typeof webSearchStatusEventSchema>

export function parseWebSearchStatusEvent(
  raw: unknown,
): WebSearchStatusEvent | null {
  const parsed = webSearchStatusEventSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export function applySearchEvent(
  current: WebSearchActivityState | undefined,
  event: WebSearchStatusEvent,
): WebSearchActivityState {
  const baseQuery = current?.query ?? null
  if (event.phase === 'started') {
    return {
      phase: 'searching',
      scope: event.scope,
      query: event.query.slice(0, SEARCH_MAX_QUERY_LENGTH),
      sources: [],
      resultCount: 0,
      errorReason: null,
      errorMessage: null,
    }
  }
  if (event.phase === 'completed') {
    const normalized = normalizeWebSources(event.sources, {
      preservePositions: true,
    })
    return {
      phase: normalized.length > 0 ? 'found' : 'empty',
      scope: event.scope,
      query: event.query ?? baseQuery,
      sources: normalized,
      resultCount: normalized.length,
      errorReason: null,
      errorMessage: null,
    }
  }
  if (event.phase === 'empty') {
    return {
      phase: 'empty',
      scope: event.scope,
      query: event.query ?? baseQuery,
      sources: [],
      resultCount: 0,
      errorReason: null,
      errorMessage: null,
    }
  }
  if (event.phase === 'failed') {
    return {
      phase: 'failed',
      scope: event.scope,
      query: baseQuery,
      sources: [],
      resultCount: 0,
      errorReason: event.reason,
      errorMessage: WEB_SEARCH_ERROR_MESSAGES[event.reason],
    }
  }
  return {
    phase: 'cancelled',
    scope: event.scope,
    query: baseQuery,
    sources: current?.sources ?? [],
    resultCount: current?.resultCount ?? 0,
    errorReason: null,
    errorMessage: null,
  }
}

export function transitionSearchPhase(
  current: WebSearchActivityState | undefined,
  nextPhase: 'generating' | 'completed' | 'cancelled',
): WebSearchActivityState | undefined {
  if (!current) return undefined
  if (nextPhase === 'generating') {
    if (current.phase === 'found') {
      return { ...current, phase: 'generating' }
    }
    return current
  }
  if (nextPhase === 'completed') {
    if (
      current.phase === 'searching' ||
      current.phase === 'found' ||
      current.phase === 'generating'
    ) {
      return current.sources.length > 0
        ? { ...current, phase: 'completed' }
        : { ...current, phase: 'empty' }
    }
    return current
  }
  if (
    current.phase === 'searching' ||
    current.phase === 'found' ||
    current.phase === 'generating'
  ) {
    return { ...current, phase: 'cancelled' }
  }
  return current
}

export function createCompletedSearchStateFromSources(
  sources: ReadonlyArray<NormalizedWebSource>,
  scope: WebSearchScope = 'single',
): WebSearchActivityState | undefined {
  if (sources.length === 0) return undefined
  return {
    phase: 'completed',
    scope,
    query: null,
    sources: [...sources],
    resultCount: sources.length,
    errorReason: null,
    errorMessage: null,
  }
}

export function isSearchActivityPending(
  state: WebSearchActivityState | undefined,
): boolean {
  return Boolean(
    state &&
      (state.phase === 'searching' ||
        state.phase === 'found' ||
        state.phase === 'generating'),
  )
}

export function formatSearchStatusLabel(state: WebSearchActivityState): string {
  switch (state.phase) {
    case 'searching':
      return 'Mencari informasi di web'
    case 'found':
      return `Menemukan ${state.resultCount} sumber`
    case 'generating':
      return 'Menyusun jawaban'
    case 'completed':
      return `Menelusuri ${state.resultCount} sumber`
    case 'empty':
      return 'Tidak ada sumber web ditemukan'
    case 'failed':
      return (
        state.errorMessage ??
        WEB_SEARCH_ERROR_MESSAGES[state.errorReason ?? 'unavailable']
      )
    case 'cancelled':
      return 'Pencarian web dibatalkan'
    default:
      return ''
  }
}
