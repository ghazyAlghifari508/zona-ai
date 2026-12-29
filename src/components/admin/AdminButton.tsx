import { cva, type VariantProps } from 'class-variance-authority'
import * as React from 'react'
import { cn } from '@/lib/utils'

const adminButtonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-admin-text/25 focus-visible:ring-offset-1 focus-visible:ring-offset-admin-surface disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary: 'bg-admin-accent text-admin-canvas hover:opacity-90',
        secondary:
          'border border-admin-border bg-admin-surface text-admin-text hover:bg-admin-nav-active',
        ghost:
          'text-admin-muted hover:bg-admin-nav-active hover:text-admin-text',
        danger: 'bg-coral text-white hover:opacity-90',
      },
      size: {
        sm: 'h-8 px-2.5',
        md: 'h-9 px-3.5',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  },
)

export interface AdminButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof adminButtonVariants> {}

export const AdminButton = React.forwardRef<
  HTMLButtonElement,
  AdminButtonProps
>(({ className, variant, size, type = 'button', ...props }, ref) => (
  <button
    ref={ref}
    type={type}
    className={cn(adminButtonVariants({ variant, size }), className)}
    {...props}
  />
))
AdminButton.displayName = 'AdminButton'
