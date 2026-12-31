import { Analytics01Icon, Cancel01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { Link } from '@tanstack/react-router'
import { useId } from 'react'
import { Button } from '@/components/ui/button'
import { useConsentPlacement } from './useConsentPlacement'

type Props = {
  onAllow: () => void
  onDecline: () => void
  onDismiss: () => void
}

export function AnalyticsConsentNotification({
  onAllow,
  onDecline,
  onDismiss,
}: Props) {
  const titleId = useId()
  const descriptionId = useId()
  const placement = useConsentPlacement()

  if (placement.mode === 'suppressed') return null

  return (
    <aside
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      data-testid="analytics-consent-notification"
      data-placement={placement.mode}
      style={placement.style}
      className="analytics-consent-notification fixed z-30 max-w-[360px] rounded-xl border border-hairline bg-pure-white p-3 text-left"
    >
      <div className="flex items-start gap-2.5">
        <HugeiconsIcon
          icon={Analytics01Icon}
          size={16}
          strokeWidth={1.75}
          className="mt-0.5 shrink-0 text-notion-blue"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <p
              id={titleId}
              className="text-[13px] font-semibold leading-5 text-ink"
            >
              Bantu tingkatkan ZonaLLM
            </p>
            <button
              type="button"
              onClick={onDismiss}
              title="Tutup"
              aria-label="Tutup notifikasi analytics"
              data-testid="analytics-consent-dismiss"
              className="-mt-0.5 -mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-ink/50 transition-colors duration-200 hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-notion-blue motion-reduce:transition-none"
            >
              <HugeiconsIcon
                icon={Cancel01Icon}
                size={13}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </button>
          </div>
          <p
            id={descriptionId}
            className="mt-1 text-[12px] leading-[1.5] text-graphite"
          >
            Izinkan analytics penggunaan untuk membantu kami meningkatkan
            ZonaLLM. Kamu bisa mengubah pilihan ini kapan saja.
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onDecline}
              data-testid="analytics-consent-decline"
              className="h-8 px-2.5 text-[12px]"
            >
              Tolak
            </Button>
            <Button
              type="button"
              size="sm"
              variant="default"
              onClick={onAllow}
              data-testid="analytics-consent-allow"
              className="h-8 px-2.5 text-[12px]"
            >
              Izinkan analytics
            </Button>
            <Link
              to="/privasi"
              className="ml-auto rounded-md px-1 py-1 text-[12px] font-medium text-ink/60 underline underline-offset-2 transition-colors duration-200 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-notion-blue motion-reduce:transition-none"
            >
              Detail privasi
            </Link>
          </div>
        </div>
      </div>
    </aside>
  )
}
