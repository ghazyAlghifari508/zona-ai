import { useRef, useState } from 'react'
import { presentAuditActivity } from '../../lib/admin/audit-activity'
import { formatAdminDateTime } from '../../lib/admin/format'
import { ADMIN_ACTIVITY_PAGE_SIZE } from '../../lib/utils/constants'
import type { ListAuditLogsResponse } from '../../server/core/admin-audit'
import { listAuditLogsFn } from '../../server/functions/admin-audit'
import { AdminButton } from './AdminButton'
import { AdminNotice } from './AdminNotice'
import { TablePagination } from './TablePagination'

interface AdminRecentActivityProps {
  initialAudit: ListAuditLogsResponse
}

export function AdminRecentActivity({
  initialAudit,
}: AdminRecentActivityProps) {
  const [audit, setAudit] = useState(initialAudit)
  const [isFetching, setIsFetching] = useState(false)
  const [auditError, setAuditError] = useState<string | null>(null)
  const requestIdRef = useRef(0)

  const fetchAudit = async (page: number) => {
    const requestId = ++requestIdRef.current
    setIsFetching(true)
    setAuditError(null)
    try {
      const result = await listAuditLogsFn({
        data: { page, limit: ADMIN_ACTIVITY_PAGE_SIZE },
      })
      if (requestId !== requestIdRef.current) return
      setAudit(result)
    } catch (error) {
      if (requestId !== requestIdRef.current) return
      setAuditError(
        error instanceof Error ? error.message : 'Gagal memuat aktivitas.',
      )
    } finally {
      if (requestId === requestIdRef.current) setIsFetching(false)
    }
  }

  return (
    <div
      data-testid="admin-recent-audit-feed"
      className="overflow-hidden rounded-lg border border-admin-border"
    >
      {audit.items.length === 0 ? (
        <p className="px-4 py-10 text-center text-[13px] text-admin-muted">
          Belum ada aktivitas.
        </p>
      ) : (
        <ul className="divide-y divide-admin-border">
          {audit.items.map((log) => {
            const activity = presentAuditActivity({
              action: log.action,
              metadata: log.metadata,
              metadataUnreadable: log.metadataUnreadable,
              adminId: log.adminId,
              adminEmail: log.adminEmail,
              currentActorName: log.adminName,
              targetId: log.targetId,
              targetType: log.targetType,
              currentTargetName: log.currentTargetName,
            })
            return (
              <li
                key={log.id}
                data-testid={`admin-activity-row-${log.id}`}
                className="flex items-center justify-between gap-4 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-admin-text">
                    {activity.actionLabel}
                  </p>
                  <p className="truncate text-[12px] text-admin-muted">
                    {activity.actorLabel}
                  </p>
                </div>
                <time className="shrink-0 text-[12px] whitespace-nowrap text-admin-muted tabular-nums">
                  {formatAdminDateTime(log.createdAt)}
                </time>
              </li>
            )
          })}
        </ul>
      )}

      {auditError ? (
        <AdminNotice
          tone="error"
          role="alert"
          action={
            <AdminButton
              variant="ghost"
              size="sm"
              onClick={() => void fetchAudit(audit.pagination.page)}
            >
              Coba lagi
            </AdminButton>
          }
        >
          {auditError}
        </AdminNotice>
      ) : null}

      <div className="border-t border-admin-border">
        <TablePagination
          ariaLabel="Navigasi aktivitas"
          page={audit.pagination.page}
          totalPages={audit.pagination.totalPages}
          total={audit.pagination.total}
          pageSize={ADMIN_ACTIVITY_PAGE_SIZE}
          disabled={isFetching}
          onPageChange={(page) => void fetchAudit(page)}
        />
      </div>
    </div>
  )
}
