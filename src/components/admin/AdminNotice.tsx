import { Alert01Icon, CheckmarkCircle02Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

interface AdminNoticeProps {
  tone: 'success' | 'error'
  children: ReactNode
  action?: ReactNode
  role?: 'alert' | 'status'
  testId?: string
}

export function AdminNotice({
  tone,
  children,
  action,
  role = 'status',
  testId,
}: AdminNoticeProps) {
  const isSuccess = tone === 'success'
  return (
    <div
      role={role}
      data-testid={testId}
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-[13px]',
        isSuccess
          ? 'border-admin-border bg-admin-sidebar text-admin-text'
          : 'border-coral/30 bg-danger-soft text-coral',
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <HugeiconsIcon
          icon={isSuccess ? CheckmarkCircle02Icon : Alert01Icon}
          size={16}
          strokeWidth={1.75}
          aria-hidden="true"
          className={cn('shrink-0', isSuccess && 'text-success')}
        />
        <span className="min-w-0">{children}</span>
      </span>
      {action}
    </div>
  )
}
