import type { ReactNode } from 'react'

interface AdminPageHeaderProps {
  title: string
  actions?: ReactNode
}

export function AdminPageHeader({ title, actions }: AdminPageHeaderProps) {
  return (
    <header className="flex min-h-9 flex-wrap items-center justify-between gap-3">
      <h1 className="text-[22px] font-semibold tracking-tight text-admin-text">
        {title}
      </h1>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </header>
  )
}
