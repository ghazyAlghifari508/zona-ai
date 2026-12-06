import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

type Props = {
  children: ReactNode
  tone?: 'default' | 'neutral' | 'success' | 'danger' | 'accent'
  className?: string
}

const toneClassName: Record<NonNullable<Props['tone']>, string> = {
  default: 'text-admin-text',
  neutral: 'text-admin-muted',
  success: 'text-success',
  danger: 'text-coral',
  accent: 'text-admin-accent',
}

export function StatusText({ children, tone = 'neutral', className }: Props) {
  return (
    <span
      className={cn(
        'text-[13px] leading-snug font-medium',
        toneClassName[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}
