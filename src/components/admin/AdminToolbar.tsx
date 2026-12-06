import { Search01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { adminControlClassName } from './AdminFormControls'

interface AdminToolbarProps {
  children: ReactNode
  className?: string
}

export function AdminToolbar({ children, className }: AdminToolbarProps) {
  return (
    <div
      className={cn(
        'flex flex-col gap-2 md:flex-row md:items-center md:justify-between',
        className,
      )}
    >
      {children}
    </div>
  )
}

export function AdminToolbarGroup({ children, className }: AdminToolbarProps) {
  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      {children}
    </div>
  )
}

export function AdminSearchField({
  className,
  ...props
}: ComponentProps<'input'>) {
  return (
    <div className={cn('relative w-full min-w-0 md:max-w-sm', className)}>
      <HugeiconsIcon
        icon={Search01Icon}
        size={16}
        strokeWidth={1.75}
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-admin-muted"
      />
      <input
        type="search"
        className={cn(adminControlClassName, 'h-9 w-full pr-3 pl-9')}
        {...props}
      />
    </div>
  )
}
