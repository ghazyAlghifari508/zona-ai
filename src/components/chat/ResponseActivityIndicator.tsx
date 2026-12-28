import { useEffect, useRef, useState } from 'react'
import {
  formatReasoningActiveLabel,
  formatReasoningSummary,
  formatWaitingLabel,
  RESPONSE_ACTIVITY_COPY,
  RESPONSE_ACTIVITY_THRESHOLDS,
  type ResponseActivityState,
  shouldShowExtendedDelayNote,
} from '@/lib/chat/response-activity'
import type { WebSearchPhase } from '@/lib/search/lifecycle'
import { cn } from '@/lib/utils'
import { TypingDots } from './TypingDots'

type Props = {
  activity?: ResponseActivityState
  isActive: boolean
  hasVisibleContent: boolean
  searchPhase?: WebSearchPhase
  compact?: boolean
}

function ReasoningPulseIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-stone"
    >
      <circle
        cx="7"
        cy="7"
        r="5.25"
        stroke="currentColor"
        strokeOpacity="0.28"
        strokeWidth="1.25"
      />
      <circle
        cx="7"
        cy="7"
        r="2.25"
        fill="currentColor"
        className="reasoning-activity-dot origin-center"
      />
    </svg>
  )
}

export function ResponseActivityIndicator({
  activity,
  isActive,
  hasVisibleContent,
  searchPhase,
  compact = false,
}: Props) {
  const fallbackStartRef = useRef<number | null>(null)
  if (isActive && !activity && !hasVisibleContent) {
    if (fallbackStartRef.current === null) {
      fallbackStartRef.current = Date.now()
    }
  } else {
    fallbackStartRef.current = null
  }

  const isSearching = searchPhase === 'searching'
  const isTerminal =
    activity?.phase === 'completed' ||
    activity?.phase === 'cancelled' ||
    activity?.phase === 'failed'
  const reasoningActive =
    isActive && !isTerminal && Boolean(activity?.reasoningActive)
  const toolActive =
    isActive && !isTerminal && !reasoningActive && Boolean(activity?.toolActive)
  const waitingAnchor = activity
    ? activity.waitingStartedAt
    : fallbackStartRef.current
  const isWaitingPhase =
    isActive &&
    !isTerminal &&
    !isSearching &&
    !reasoningActive &&
    !toolActive &&
    !hasVisibleContent &&
    waitingAnchor !== null

  const shouldTick = reasoningActive || isWaitingPhase
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!shouldTick) return
    const interval = window.setInterval(() => {
      setNow(Date.now())
    }, RESPONSE_ACTIVITY_THRESHOLDS.tickIntervalMs)
    return () => window.clearInterval(interval)
  }, [shouldTick])

  const showReasoningSummary =
    Boolean(activity?.reasoningObserved) &&
    !reasoningActive &&
    activity?.phase !== 'cancelled' &&
    (activity?.phase !== 'failed' || hasVisibleContent)

  const summaryNode = showReasoningSummary ? (
    <p
      data-testid="reasoning-summary"
      className={cn(
        'text-[12.5px] font-medium leading-snug text-stone',
        compact ? 'mb-2' : 'mb-1',
      )}
    >
      {formatReasoningSummary(
        activity?.reasoningDurationMs ?? null,
        Boolean(activity?.reasoningDurationReliable),
      )}
    </p>
  ) : null

  if (reasoningActive) {
    const reasoningElapsedMs = Math.max(
      0,
      now - (activity?.reasoningStartedAt ?? now),
    )
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="reasoning-activity-indicator"
        className={cn(
          'inline-flex min-h-[24px] max-w-full items-center gap-2 text-[12.5px] font-medium text-stone',
          compact ? 'mb-1.5' : '',
        )}
      >
        <ReasoningPulseIcon />
        <span className="truncate">
          {formatReasoningActiveLabel(reasoningElapsedMs)}
        </span>
      </div>
    )
  }

  if (toolActive) {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="tool-activity-indicator"
        className={cn(
          'inline-flex min-h-[24px] max-w-full items-center gap-2 text-[12.5px] font-medium text-stone',
          compact ? 'mb-1.5' : '',
        )}
      >
        <span
          aria-hidden="true"
          className="reasoning-activity-dot h-1.5 w-1.5 shrink-0 rounded-full bg-stone"
        />
        <span className="truncate">{RESPONSE_ACTIVITY_COPY.toolActive}</span>
      </div>
    )
  }

  if (isWaitingPhase && waitingAnchor !== null) {
    const waitingElapsedMs = Math.max(0, now - waitingAnchor)
    const waitingLabel = formatWaitingLabel(waitingElapsedMs)

    if (waitingLabel === null) {
      if (searchPhase === 'found') return summaryNode
      return (
        <>
          {summaryNode}
          <TypingDots />
        </>
      )
    }

    return (
      <>
        {summaryNode}
        <div
          role="status"
          aria-live="polite"
          data-testid="waiting-activity-indicator"
          className={cn(
            'flex min-h-[24px] flex-col gap-0.5 text-[12.5px] leading-snug text-stone',
            compact ? 'mb-1.5' : '',
          )}
        >
          <span className="font-medium">{waitingLabel}</span>
          {shouldShowExtendedDelayNote(waitingElapsedMs) && (
            <span className="text-[12px] text-stone/85">
              {RESPONSE_ACTIVITY_COPY.extendedDelayNote}
            </span>
          )}
        </div>
      </>
    )
  }

  return summaryNode
}
