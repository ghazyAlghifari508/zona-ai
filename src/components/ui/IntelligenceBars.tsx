import {
  calculateIntelligenceBars,
  formatIntelligenceBars,
} from '@/lib/models/intelligence'
import { cn } from '@/lib/utils'

const BAR_HEIGHTS = [5, 8, 11, 14, 17] as const

export function IntelligenceBars({
  index,
  labelMode = 'none',
  className,
}: {
  index: number | null | undefined
  labelMode?: 'none' | 'always' | 'unknown'
  className?: string
}) {
  const bars = calculateIntelligenceBars(index)
  const unknown = bars === null
  const showLabel =
    labelMode === 'always' || (labelMode === 'unknown' && unknown)
  const color =
    bars === null
      ? 'var(--color-hairline-strong)'
      : bars >= 4
        ? 'var(--color-coral)'
        : bars === 3
          ? 'var(--color-marigold)'
          : 'var(--color-sky-wash)'

  return (
    <span
      data-testid="intelligence-bars"
      data-bars={unknown ? 'unknown' : String(bars)}
      className={cn('inline-flex items-center gap-1.5', className)}
    >
      <span
        role="img"
        aria-label={formatIntelligenceBars(bars)}
        className="flex items-end gap-[2.5px]"
      >
        {BAR_HEIGHTS.map((height, slot) => (
          <span
            key={height}
            aria-hidden="true"
            className="w-1 rounded-[1.5px]"
            style={{
              height,
              background:
                !unknown && slot < bars
                  ? color
                  : 'var(--color-hairline-strong)',
            }}
          />
        ))}
      </span>
      {showLabel && (
        <span
          data-testid="intelligence-bars-label"
          className={cn(
            'text-[11.5px] leading-none',
            unknown ? 'text-stone' : 'text-graphite',
          )}
        >
          {formatIntelligenceBars(bars)}
        </span>
      )}
    </span>
  )
}
