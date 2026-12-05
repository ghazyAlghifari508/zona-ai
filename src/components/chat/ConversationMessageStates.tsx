import { RefreshIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { Button } from '@/components/ui/button'

export function ConversationLoading() {
  return (
    <div
      aria-label="Memuat percakapan"
      data-testid="conversation-loading"
      role="status"
      className="mx-auto flex w-full max-w-[860px] flex-1 flex-col gap-5 px-4 pt-8 lg:px-6"
    >
      <span className="sr-only">Memuat percakapan</span>
      <div className="h-3 w-2/5 animate-pulse rounded-sm bg-paper motion-reduce:animate-none" />
      <div className="space-y-3 pl-8">
        <div className="h-3 w-4/5 animate-pulse rounded-sm bg-paper motion-reduce:animate-none" />
        <div className="h-3 w-3/5 animate-pulse rounded-sm bg-paper motion-reduce:animate-none" />
        <div className="h-3 w-2/3 animate-pulse rounded-sm bg-paper motion-reduce:animate-none" />
      </div>
    </div>
  )
}

export function ConversationLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="alert"
      data-testid="conversation-load-error"
      className="mx-auto flex w-full max-w-[860px] flex-1 flex-col items-center justify-center gap-3 px-4 text-center lg:px-6"
    >
      <p className="text-[14px] text-ink">Percakapan gagal dimuat.</p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={onRetry}
        data-testid="conversation-load-error-retry"
      >
        <HugeiconsIcon
          icon={RefreshIcon}
          size={15}
          strokeWidth={1.75}
          aria-hidden="true"
        />
        Coba lagi
      </Button>
    </div>
  )
}
