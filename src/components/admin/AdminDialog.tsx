import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'

export function AdminDialogContent({
  className,
  ...props
}: ComponentProps<typeof DialogContent>) {
  return (
    <DialogContent
      className={cn(
        'admin-theme gap-5 rounded-lg border-admin-border bg-admin-surface p-6 text-admin-text focus:outline-none focus-visible:outline-none',
        className,
      )}
      {...props}
    />
  )
}

export function AdminDialogTitle({
  className,
  ...props
}: ComponentProps<typeof DialogTitle>) {
  return (
    <DialogTitle
      className={cn('text-[17px] font-semibold text-admin-text', className)}
      {...props}
    />
  )
}

export function AdminDialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogDescription>) {
  return (
    <DialogDescription
      className={cn('text-[13px] text-admin-muted', className)}
      {...props}
    />
  )
}
