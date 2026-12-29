'use client'

import {
  Alert02Icon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useEffect } from 'react'

export type ToastTone = 'success' | 'error'

type ToastProps = {
  tone?: ToastTone
  title?: string
  message: string
  detail?: string
  code?: string
  onClose?: () => void
  durationMs?: number
  testId?: string
}

export function Toast({
  tone = 'error',
  title,
  message,
  detail,
  code,
  onClose,
  durationMs = 5000,
  testId,
}: ToastProps) {
  useEffect(() => {
    if (!onClose) return
    const timer = window.setTimeout(onClose, durationMs)
    return () => window.clearTimeout(timer)
  }, [onClose, durationMs])

  const isSuccess = tone === 'success'
  return (
    <div
      role={isSuccess ? 'status' : 'alert'}
      data-testid={testId ?? (isSuccess ? 'success-toast' : 'error-toast')}
      className="fixed right-6 bottom-6 z-[60] flex max-w-[360px] items-start gap-2.5 rounded-lg border border-hairline bg-pure-white p-3 text-sm text-ink"
    >
      <HugeiconsIcon
        icon={isSuccess ? CheckmarkCircle02Icon : Alert02Icon}
        size={16}
        strokeWidth={1.75}
        className={`mt-0.5 shrink-0 ${isSuccess ? 'text-success' : ''}`}
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1">
        {title && <span className="block font-semibold text-ink">{title}</span>}
        <span className="block text-[13px] leading-snug">
          {code && <span className="mr-1 text-xs opacity-70">{code}</span>}
          {message}
        </span>
        {detail && (
          <span className="mt-0.5 block text-[12px] leading-snug text-stone">
            {detail}
          </span>
        )}
      </span>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup notifikasi"
          className="shrink-0 rounded-[10px] p-0.5 hover:opacity-70"
        >
          <HugeiconsIcon
            icon={Cancel01Icon}
            size={14}
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </button>
      )}
    </div>
  )
}

export function ErrorToast({
  message,
  code,
  onClose,
  durationMs = 5000,
}: {
  message: string
  code?: string
  onClose?: () => void
  durationMs?: number
}) {
  return (
    <Toast
      tone="error"
      message={message}
      code={code}
      onClose={onClose}
      durationMs={durationMs}
      testId="error-toast"
    />
  )
}
