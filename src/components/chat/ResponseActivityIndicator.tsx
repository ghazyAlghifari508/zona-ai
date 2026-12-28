import { type ReactNode, useEffect, useRef, useState } from 'react'
import {
  formatReasoningSummary,
  RESPONSE_ACTIVITY_COPY,
  RESPONSE_ACTIVITY_THRESHOLDS,
  type ResponseActivityState,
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
  /** Catalog entry of the answering model, for the waiting copy. */
  model?: { vendor?: string; displayName?: string } | null
}

/** A stroke orbiting a track: waiting on the model or its tool input. */
function OrbitIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      className="activity-orbit shrink-0 text-stone"
    >
      <circle
        cx="7"
        cy="7"
        r="5.25"
        stroke="currentColor"
        strokeOpacity="0.22"
        strokeWidth="1.5"
      />
      <path
        d="M7 1.75a5.25 5.25 0 0 1 5.25 5.25"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  )
}

/** Linked nodes lighting in turn: the model is reasoning. */
function ReasoningIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-stone"
    >
      <path
        d="M7 2.75 11.5 10.5h-9Z"
        stroke="currentColor"
        strokeOpacity="0.3"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <circle
        className="activity-node"
        cx="7"
        cy="2.75"
        r="1.75"
        fill="currentColor"
      />
      <circle
        className="activity-node"
        cx="11.5"
        cy="10.5"
        r="1.75"
        fill="currentColor"
      />
      <circle
        className="activity-node"
        cx="2.5"
        cy="10.5"
        r="1.75"
        fill="currentColor"
      />
    </svg>
  )
}

function ActivityLine({
  icon,
  label,
  elapsedMs,
  testId,
  compact,
}: {
  icon: ReactNode
  label: string
  /** Shown as whole seconds; omitted while too short to matter. */
  elapsedMs?: number
  testId: string
  compact: boolean
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid={testId}
      className={cn(
        'flex min-h-[24px] max-w-full items-center gap-2 text-[12.5px] font-medium leading-snug text-stone',
        compact ? 'mb-1.5' : '',
      )}
    >
      {icon}
      <span className="activity-shimmer min-w-0 truncate">{label}</span>
      {elapsedMs !== undefined && (
        // Hidden from screen readers so the live region stays quiet each tick.
        <span aria-hidden="true" className="shrink-0 tabular-nums">
          · {Math.floor(elapsedMs / 1000)} dtk
        </span>
      )}
    </div>
  )
}

export function ResponseActivityIndicator({
  activity,
  isActive,
  hasVisibleContent,
  searchPhase,
  compact = false,
  model,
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
    setNow(Date.now())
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
      <ActivityLine
        icon={<ReasoningIcon />}
        label={RESPONSE_ACTIVITY_COPY.reasoningActive}
        elapsedMs={reasoningElapsedMs >= 1_000 ? reasoningElapsedMs : undefined}
        testId="reasoning-activity-indicator"
        compact={compact}
      />
    )
  }

  if (toolActive) {
    return (
      <ActivityLine
        icon={<OrbitIcon />}
        label={RESPONSE_ACTIVITY_COPY.toolActive}
        testId="tool-activity-indicator"
        compact={compact}
      />
    )
  }

  if (isWaitingPhase && waitingAnchor !== null) {
    const waitingElapsedMs = Math.max(0, now - waitingAnchor)

    if (waitingElapsedMs < RESPONSE_ACTIVITY_THRESHOLDS.waitingLabelMs) {
      if (searchPhase === 'found') return summaryNode
      return (
        <>
          {summaryNode}
          <TypingDots />
        </>
      )
    }

    // The vendor reads shorter than the display name; Auto has neither.
    const modelName =
      model?.vendor && model.vendor !== 'Zona'
        ? model.vendor
        : model?.displayName && model.displayName !== 'Auto'
          ? model.displayName
          : 'model'
    return (
      <>
        {summaryNode}
        <ActivityLine
          icon={<OrbitIcon />}
          label={`Menunggu respons ${modelName}`}
          elapsedMs={
            waitingElapsedMs >= RESPONSE_ACTIVITY_THRESHOLDS.waitingElapsedMs
              ? waitingElapsedMs
              : undefined
          }
          testId="waiting-activity-indicator"
          compact={compact}
        />
        {waitingElapsedMs >=
          RESPONSE_ACTIVITY_THRESHOLDS.extendedDelayNoteMs && (
          <p className="text-[12px] leading-snug text-stone">
            {RESPONSE_ACTIVITY_COPY.extendedDelayNote}
          </p>
        )}
      </>
    )
  }

  return summaryNode
}
