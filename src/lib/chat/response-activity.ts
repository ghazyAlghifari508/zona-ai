import { z } from 'zod'

export const RESPONSE_ACTIVITY_THRESHOLDS = {
  waitingLabelMs: 5_000,
  waitingElapsedMs: 15_000,
  extendedDelayNoteMs: 45_000,
  tickIntervalMs: 1_000,
} as const

export const RESPONSE_ACTIVITY_COPY = {
  waiting: 'Menunggu respons model...',
  extendedDelayNote: 'Respons model membutuhkan waktu lebih lama.',
  reasoningActive: 'Sedang berpikir...',
  reasoningSummaryFallback: 'Selesai berpikir',
  reasoningSubSecond: 'Berpikir kurang dari 1 detik',
  toolActive: 'Memproses data...',
} as const

const MAX_REASONING_DURATION_MS = 3_600_000

export const reasoningStatusEventSchema = z.discriminatedUnion('phase', [
  z.object({
    type: z.literal('reasoning-status'),
    phase: z.literal('started'),
    scope: z.enum(['single', 'compare']).default('single'),
  }),
  z.object({
    type: z.literal('reasoning-status'),
    phase: z.literal('completed'),
    scope: z.enum(['single', 'compare']).default('single'),
    durationMs: z
      .number()
      .int()
      .nonnegative()
      .max(MAX_REASONING_DURATION_MS)
      .nullable()
      .optional(),
  }),
])

export const toolStatusEventSchema = z.discriminatedUnion('phase', [
  z.object({
    type: z.literal('tool-status'),
    phase: z.literal('started'),
    scope: z.enum(['single', 'compare']).default('single'),
  }),
  z.object({
    type: z.literal('tool-status'),
    phase: z.literal('completed'),
    scope: z.enum(['single', 'compare']).default('single'),
  }),
])

export type ReasoningStatusEvent = z.infer<typeof reasoningStatusEventSchema>
export type ToolStatusEvent = z.infer<typeof toolStatusEventSchema>
export type ResponseActivityWireEvent = ReasoningStatusEvent | ToolStatusEvent

export type ResponseActivityPhase =
  | 'waiting'
  | 'reasoning'
  | 'tool'
  | 'streaming'
  | 'completed'
  | 'cancelled'
  | 'failed'

export type ResponseActivityState = {
  phase: ResponseActivityPhase
  requestStartedAt: number
  waitingStartedAt: number | null
  reasoningActive: boolean
  reasoningStartedAt: number | null
  reasoningObserved: boolean
  reasoningDurationMs: number | null
  reasoningDurationReliable: boolean
  toolActive: boolean
}

export function parseReasoningStatusEvent(
  raw: unknown,
): ReasoningStatusEvent | null {
  const parsed = reasoningStatusEventSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export function parseToolStatusEvent(raw: unknown): ToolStatusEvent | null {
  const parsed = toolStatusEventSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export function createInitialResponseActivity(
  now = Date.now(),
  options: { waitingStartedAt?: number | null } = {},
): ResponseActivityState {
  return {
    phase: 'waiting',
    requestStartedAt: now,
    waitingStartedAt:
      options.waitingStartedAt === undefined ? now : options.waitingStartedAt,
    reasoningActive: false,
    reasoningStartedAt: null,
    reasoningObserved: false,
    reasoningDurationMs: null,
    reasoningDurationReliable: false,
    toolActive: false,
  }
}

export function pauseResponseWaitingClock(
  current: ResponseActivityState | undefined,
  now = Date.now(),
): ResponseActivityState {
  const base = current ?? createInitialResponseActivity(now)
  if (
    base.phase === 'completed' ||
    base.phase === 'cancelled' ||
    base.phase === 'failed'
  ) {
    return base
  }
  return { ...base, waitingStartedAt: null }
}

export function resetResponseWaitingClock(
  current: ResponseActivityState | undefined,
  now = Date.now(),
): ResponseActivityState {
  const base = current ?? createInitialResponseActivity(now)
  if (
    base.phase === 'completed' ||
    base.phase === 'cancelled' ||
    base.phase === 'failed' ||
    base.phase === 'streaming'
  ) {
    return base
  }
  return { ...base, waitingStartedAt: now }
}

function accumulateReasoningDuration(
  state: ResponseActivityState,
  now: number,
): { durationMs: number | null; reliable: boolean } {
  if (state.reasoningStartedAt === null) {
    return {
      durationMs: state.reasoningDurationMs,
      reliable: state.reasoningDurationReliable,
    }
  }
  const delta = Math.max(0, now - state.reasoningStartedAt)
  return {
    durationMs: (state.reasoningDurationMs ?? 0) + delta,
    reliable: true,
  }
}

export function applyReasoningStatusEvent(
  current: ResponseActivityState | undefined,
  event: ReasoningStatusEvent,
  now = Date.now(),
): ResponseActivityState {
  const base = current ?? createInitialResponseActivity(now)
  if (
    base.phase === 'completed' ||
    base.phase === 'cancelled' ||
    base.phase === 'failed'
  ) {
    return base
  }

  if (event.phase === 'started') {
    return {
      ...base,
      phase: 'reasoning',
      reasoningActive: true,
      reasoningObserved: true,
      reasoningStartedAt: base.reasoningStartedAt ?? now,
    }
  }

  const serverDuration =
    typeof event.durationMs === 'number' && Number.isFinite(event.durationMs)
      ? Math.max(0, Math.round(event.durationMs))
      : null
  const measured =
    serverDuration !== null
      ? { durationMs: serverDuration, reliable: true }
      : accumulateReasoningDuration(base, now)

  return {
    ...base,
    phase: base.toolActive
      ? 'tool'
      : base.phase === 'streaming'
        ? 'streaming'
        : 'waiting',
    reasoningActive: false,
    reasoningStartedAt: null,
    reasoningObserved: true,
    reasoningDurationMs: measured.durationMs,
    reasoningDurationReliable: measured.reliable,
    waitingStartedAt: base.phase === 'streaming' ? base.waitingStartedAt : now,
  }
}

export function applyToolStatusEvent(
  current: ResponseActivityState | undefined,
  event: ToolStatusEvent,
  now = Date.now(),
): ResponseActivityState {
  const base = current ?? createInitialResponseActivity(now)
  if (
    base.phase === 'completed' ||
    base.phase === 'cancelled' ||
    base.phase === 'failed'
  ) {
    return base
  }

  if (event.phase === 'started') {
    const pausedReasoning = base.reasoningActive
      ? accumulateReasoningDuration(base, now)
      : {
          durationMs: base.reasoningDurationMs,
          reliable: base.reasoningDurationReliable,
        }
    return {
      ...base,
      phase: 'tool',
      toolActive: true,
      reasoningActive: false,
      reasoningStartedAt: null,
      reasoningDurationMs: pausedReasoning.durationMs,
      reasoningDurationReliable: pausedReasoning.reliable,
    }
  }

  return {
    ...base,
    phase: base.phase === 'streaming' ? 'streaming' : 'waiting',
    toolActive: false,
    waitingStartedAt: base.phase === 'streaming' ? base.waitingStartedAt : now,
  }
}

export function transitionResponseActivityOnContent(
  current: ResponseActivityState | undefined,
  now = Date.now(),
): ResponseActivityState {
  const base = current ?? createInitialResponseActivity(now)
  if (
    base.phase === 'completed' ||
    base.phase === 'cancelled' ||
    base.phase === 'failed'
  ) {
    return base
  }
  const reasoning = base.reasoningActive
    ? accumulateReasoningDuration(base, now)
    : {
        durationMs: base.reasoningDurationMs,
        reliable: base.reasoningDurationReliable,
      }
  return {
    ...base,
    phase: 'streaming',
    reasoningActive: false,
    reasoningStartedAt: null,
    reasoningDurationMs: reasoning.durationMs,
    reasoningDurationReliable: reasoning.reliable,
    toolActive: false,
  }
}

export function finalizeResponseActivity(
  current: ResponseActivityState | undefined,
  terminal: 'completed' | 'cancelled' | 'failed',
  now = Date.now(),
): ResponseActivityState | undefined {
  if (!current) return undefined
  if (
    current.phase === 'completed' ||
    current.phase === 'cancelled' ||
    current.phase === 'failed'
  ) {
    return current
  }
  if (terminal === 'completed' && current.reasoningActive) {
    const reasoning = accumulateReasoningDuration(current, now)
    return {
      ...current,
      phase: 'completed',
      reasoningActive: false,
      reasoningStartedAt: null,
      reasoningDurationMs: reasoning.durationMs,
      reasoningDurationReliable: reasoning.reliable,
      toolActive: false,
    }
  }
  return {
    ...current,
    phase: terminal,
    reasoningActive: false,
    reasoningStartedAt: null,
    toolActive: false,
  }
}

export function formatWaitingLabel(elapsedMs: number): string | null {
  if (elapsedMs < RESPONSE_ACTIVITY_THRESHOLDS.waitingLabelMs) {
    return null
  }
  if (elapsedMs < RESPONSE_ACTIVITY_THRESHOLDS.waitingElapsedMs) {
    return RESPONSE_ACTIVITY_COPY.waiting
  }
  const seconds = Math.max(0, Math.floor(elapsedMs / 1000))
  return `Menunggu respons model · ${seconds} dtk`
}

export function shouldShowExtendedDelayNote(elapsedMs: number): boolean {
  return elapsedMs >= RESPONSE_ACTIVITY_THRESHOLDS.extendedDelayNoteMs
}

export function formatReasoningActiveLabel(elapsedMs: number): string {
  if (elapsedMs < 1_000) return RESPONSE_ACTIVITY_COPY.reasoningActive
  const seconds = Math.max(1, Math.floor(elapsedMs / 1000))
  return `Sedang berpikir · ${seconds} dtk`
}

export function formatReasoningSummary(
  durationMs: number | null,
  reliable: boolean,
): string {
  if (!reliable || durationMs === null || !Number.isFinite(durationMs)) {
    return RESPONSE_ACTIVITY_COPY.reasoningSummaryFallback
  }
  if (durationMs < 1_000) {
    return RESPONSE_ACTIVITY_COPY.reasoningSubSecond
  }
  const seconds = Math.max(1, Math.floor(durationMs / 1000))
  return `Berpikir selama ${seconds} detik`
}
