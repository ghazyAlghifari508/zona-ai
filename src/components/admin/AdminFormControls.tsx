import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { NativeSelect } from '../ui/native-select'

export const adminControlClassName =
  'rounded-md border border-admin-border bg-admin-surface text-[13px] text-admin-text placeholder:text-admin-muted transition-colors focus:border-admin-text/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-admin-text/20 disabled:cursor-not-allowed disabled:opacity-50'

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

export function AdminSwitch({
  checked,
  onCheckedChange,
  disabled = false,
  labelledBy,
  className,
  ...props
}: Omit<ComponentProps<'button'>, 'onChange' | 'type'> & {
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  labelledBy?: string
}) {
  return (
    <button
      {...props}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-text/25 focus-visible:ring-offset-1 focus-visible:ring-offset-admin-surface disabled:cursor-not-allowed disabled:opacity-50',
        checked
          ? 'border-admin-text bg-admin-text'
          : 'border-admin-border bg-admin-surface',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none block h-3.5 w-3.5 rounded-full transition-transform',
          checked
            ? 'translate-x-[18px] bg-admin-canvas'
            : 'translate-x-0.5 bg-admin-text/35',
        )}
      />
    </button>
  )
}
