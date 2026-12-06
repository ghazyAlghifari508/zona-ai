import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { NativeSelect } from '../ui/native-select'

export const adminControlClassName =
  'rounded-md border border-admin-border bg-admin-surface text-[13px] text-admin-text placeholder:text-admin-muted transition-colors focus:border-admin-text/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-admin-accent/35 disabled:cursor-not-allowed disabled:opacity-50'

export function AdminSelect({
  className,
  ...props
}: ComponentProps<typeof NativeSelect>) {
  return (
    <NativeSelect
      className={cn(adminControlClassName, 'h-9', className)}
      {...props}
    />
  )
}

export function AdminInput({ className, ...props }: ComponentProps<'input'>) {
  return (
    <input
      className={cn(adminControlClassName, 'h-9 w-full px-3', className)}
      {...props}
    />
  )
}

export function AdminTextarea({
  className,
  ...props
}: ComponentProps<'textarea'>) {
  return (
    <textarea
      className={cn(adminControlClassName, 'w-full px-3 py-2', className)}
      {...props}
    />
  )
}

interface AdminFieldProps {
  label: string
  htmlFor: string
  hint?: string
  error?: string | null
  children: ReactNode
  className?: string
}

export function AdminField({
  label,
  htmlFor,
  hint,
  error,
  children,
  className,
}: AdminFieldProps) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <label
        htmlFor={htmlFor}
        className="text-[13px] font-medium text-admin-text"
      >
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-[12px] text-coral">{error}</p>
      ) : hint ? (
        <p className="text-[12px] text-admin-muted">{hint}</p>
      ) : null}
    </div>
  )
}
