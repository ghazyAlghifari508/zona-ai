import { Alert02Icon, ReloadIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'

/** Sits under a partial answer, which stays on screen. */
export function InterruptedResponseNotice({
  code,
  unsaved = false,
  onRetry,
  retryTestId,
}: {
  code?: string
  /** The server failed to store what is shown. */
  unsaved?: boolean
  onRetry?: () => void
  retryTestId?: string
}) {
  return (
    <div
      data-testid="interrupted-notice"
      role="status"
      className="flex min-w-0 items-start gap-2 pt-1 text-[13px] leading-relaxed text-stone"
    >
      <HugeiconsIcon
        icon={Alert02Icon}
        size={15}
        strokeWidth={1.75}
        className="mt-[3px] shrink-0"
        aria-hidden="true"
      />
      <div className="min-w-0">
        <p className="text-ink">Respons terhenti sebelum selesai.</p>
        <p>
          {unsaved
            ? 'Bagian ini belum tersimpan dan akan hilang saat halaman dimuat ulang.'
            : 'Bagian jawaban yang sudah diterima tetap tersedia.'}
        </p>
        <div className="flex flex-wrap items-center gap-x-3">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              data-testid={retryTestId}
              className="-ml-2 inline-flex min-h-8 items-center gap-1.5 rounded-md px-2 text-[13px] font-medium text-ink hover:bg-ink/5"
            >
              <HugeiconsIcon
                icon={ReloadIcon}
                size={14}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Coba lagi
            </button>
          )}
          {code && <span className="text-[11px]">{code}</span>}
        </div>
      </div>
    </div>
  )
}
