import type { ReactNode } from 'react'
import { TableCell, TableRow } from '../ui/table'

interface AdminTableStateProps {
  colSpan: number
  title: string
  description?: string
  action?: ReactNode
  testId?: string
  role?: 'alert' | 'status'
}

export function AdminTableState({
  colSpan,
  title,
  description,
  action,
  testId,
  role,
}: AdminTableStateProps) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={colSpan} className="py-12">
        <div
          role={role}
          data-testid={testId}
          className="flex flex-col items-center gap-1 text-center"
        >
          <p className="text-[14px] font-medium text-admin-text">{title}</p>
          {description ? (
            <p className="max-w-md text-[13px] text-admin-muted">
              {description}
            </p>
          ) : null}
          {action ? <div className="mt-3">{action}</div> : null}
        </div>
      </TableCell>
    </TableRow>
  )
}
