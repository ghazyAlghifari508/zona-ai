import { Toggle } from '@base-ui-components/react/toggle'
import { Tooltip } from '@base-ui-components/react/tooltip'
import { ThumbsDownIcon, ThumbsUpIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  createContext,
  type ReactNode,
  type Ref,
  useContext,
  useId,
  useRef,
  useState,
} from 'react'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import {
  DISLIKE_REASON_LABELS,
  DISLIKE_REASONS,
  getNextResponseRating,
  type ResponseRatingState,
} from '@/lib/chat/response-rating'
import { cn } from '@/lib/utils'

const NO_PENDING_RATINGS: ReadonlySet<string> = new Set()
const ResponseRatingPendingContext =
  createContext<ReadonlySet<string>>(NO_PENDING_RATINGS)

export function ResponseRatingPendingProvider({
  value = NO_PENDING_RATINGS,
  children,
}: {
  value?: ReadonlySet<string>
  children: ReactNode
}) {
  return (
    <ResponseRatingPendingContext.Provider value={value}>
      {children}
    </ResponseRatingPendingContext.Provider>
  )
}

type Props = {
  testId: string
  generationRunId: string
  state: ResponseRatingState
  onChange: (next: ResponseRatingState) => void
  className?: string
}

export function ResponseRatingControls({
  testId,
  generationRunId,
  state,
  onChange,
  className,
}: Props) {
  const [reasonMenuOpen, setReasonMenuOpen] = useState(false)
  const dislikeButtonRef = useRef<HTMLButtonElement>(null)
  const pendingRatingIds = useContext(ResponseRatingPendingContext)
  const isSaving = pendingRatingIds.has(generationRunId)
  const isLiked = state.rating === 'like'
  const isDisliked = state.rating === 'dislike'

  return (
    <div className="inline-flex items-center gap-1">
      <RatingToggle
        testId={`${testId}-like`}
        label="Suka"
        tooltip={isLiked ? 'Batalkan suka' : 'Suka'}
        pressed={isLiked}
        pending={isSaving}
        icon={ThumbsUpIcon}
        className={className}
        onPressedChange={() => {
          setReasonMenuOpen(false)
          onChange(getNextResponseRating(state, 'like'))
        }}
      />
      <Popover
        open={isDisliked && reasonMenuOpen}
        onOpenChange={setReasonMenuOpen}
      >
        <PopoverAnchor asChild>
          <span className="inline-flex">
            <RatingToggle
              testId={`${testId}-dislike`}
              label="Tidak suka"
              tooltip={isDisliked ? 'Batalkan tidak suka' : 'Tidak suka'}
              pressed={isDisliked}
              pending={isSaving}
              icon={ThumbsDownIcon}
              buttonRef={dislikeButtonRef}
              className={className}
              onPressedChange={() => {
                const next = getNextResponseRating(state, 'dislike')
                setReasonMenuOpen(next.rating === 'dislike')
                onChange(next)
              }}
            />
          </span>
        </PopoverAnchor>
        <PopoverContent
          align="end"
          sideOffset={6}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            dislikeButtonRef.current?.focus()
          }}
          className="w-52 p-2"
          data-testid={`${testId}-reasons`}
        >
          <p className="px-1.5 pb-1 text-[12px] font-medium text-stone">
            Alasan (opsional)
          </p>
          <div className="flex flex-col">
            {DISLIKE_REASONS.map((reason) => (
              <button
                key={reason}
                type="button"
                data-testid={`${testId}-reason-${reason}`}
                onClick={() => {
                  setReasonMenuOpen(false)
                  onChange({ rating: 'dislike', reason })
                }}
                className="rounded-md px-2 py-1.5 text-left text-[13px] text-ink hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-notion-blue"
              >
                {DISLIKE_REASON_LABELS[reason]}
              </button>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}

function RatingToggle({
  testId,
  label,
  tooltip,
  pressed,
  pending,
  icon,
  className,
  buttonRef,
  onPressedChange,
}: {
  testId: string
  label: string
  tooltip: string
  pressed: boolean
  pending: boolean
  icon: typeof ThumbsUpIcon
  className?: string
  buttonRef?: Ref<HTMLButtonElement>
  onPressedChange: () => void
}) {
  const tooltipId = useId()
  const [tooltipOpen, setTooltipOpen] = useState(false)
  return (
    <Tooltip.Root onOpenChange={setTooltipOpen}>
      <Tooltip.Trigger
        render={
          <Toggle
            pressed={pressed}
            onPressedChange={onPressedChange}
            aria-label={label}
            aria-busy={pending || undefined}
            aria-describedby={tooltipOpen ? tooltipId : undefined}
            ref={buttonRef}
            data-testid={testId}
            className={cn(
              'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-stone transition-colors hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-notion-blue data-[pressed]:bg-ink/5 data-[pressed]:text-ink',
              pending && 'opacity-60',
              className,
            )}
          />
        }
      >
        <HugeiconsIcon
          icon={icon}
          size={14}
          strokeWidth={1.75}
          fill={pressed ? 'currentColor' : 'none'}
          aria-hidden="true"
        />
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={6}>
          <Tooltip.Popup
            id={tooltipId}
            role="tooltip"
            className="rounded-md bg-ink px-2 py-1 text-[12px] font-medium text-pure-white"
          >
            {tooltip}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
