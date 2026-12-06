import { MoreVerticalIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu'

interface AdminRowMenuProps {
  label: string
  testId?: string
  title?: string
  disabled?: boolean
  children: ReactNode
}

export function AdminRowMenu({
  label,
  testId,
  title,
  disabled = false,
  children,
}: AdminRowMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <button
          type="button"
          aria-label={label}
          data-testid={testId}
          title={title}
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-admin-muted transition-colors hover:bg-admin-nav-active hover:text-admin-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent/35 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <HugeiconsIcon
            icon={MoreVerticalIcon}
            size={16}
            strokeWidth={1.75}
            aria-hidden="true"
          />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="admin-theme min-w-44 border-admin-border bg-admin-surface text-admin-text"
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function AdminRowMenuItem({
  destructive = false,
  className,
  ...props
}: ComponentProps<typeof DropdownMenuItem> & { destructive?: boolean }) {
  return (
    <DropdownMenuItem
      className={cn(
        'gap-2 text-[13px] text-admin-text focus:bg-admin-nav-active focus:text-admin-text',
        destructive && 'text-coral focus:text-coral',
        className,
      )}
      {...props}
    />
  )
}

export function AdminRowMenuSeparator({
  className,
  ...props
}: ComponentProps<typeof DropdownMenuSeparator>) {
  return (
    <DropdownMenuSeparator
      className={cn('bg-admin-border', className)}
      {...props}
    />
  )
}
