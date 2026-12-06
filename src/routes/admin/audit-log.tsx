import { Copy01Icon, EyeIcon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { AdminButton } from '../../components/admin/AdminButton'
import {
  AdminDialogContent,
  AdminDialogDescription,
  AdminDialogTitle,
} from '../../components/admin/AdminDialog'
import { AdminSelect } from '../../components/admin/AdminFormControls'
import { AdminNotice } from '../../components/admin/AdminNotice'
import { AdminPageHeader } from '../../components/admin/AdminPageHeader'
import { AdminTableState } from '../../components/admin/AdminTableState'
import {
  AdminSearchField,
  AdminToolbar,
  AdminToolbarGroup,
} from '../../components/admin/AdminToolbar'
import { TablePagination } from '../../components/admin/TablePagination'
import {
  Accordion,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from '../../components/ui/cnippet-accordion'
import {
  Dialog,
  DialogClose,
  DialogFooter,
  DialogHeader,
} from '../../components/ui/dialog'
import { NativeSelectOption } from '../../components/ui/native-select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table'
import { UserAvatar } from '../../components/ui/UserAvatar'
import {
  AUDIT_ACTION_FILTER_OPTIONS,
  type AuditActionFilterValue,
  presentAuditActivity,
} from '../../lib/admin/audit-activity'
import { formatAdminDateTime } from '../../lib/admin/format'
import type { AuditLogItem } from '../../server/core/admin-audit'
import { listAuditLogsFn } from '../../server/functions/admin-audit'

export const Route = createFileRoute('/admin/audit-log')({
  staleTime: 30_000,
  loader: async () => {
    const auditData = await listAuditLogsFn({
      data: { page: 1, limit: 20 },
    })
    return { auditData }
  },
  component: AdminAuditLogPage,
})

export interface AdminAuditLogViewProps {
  initialData: {
    items: AuditLogItem[]
    pagination: {
      total: number
      page: number
      limit: number
      totalPages: number
    }
  }
}

function presentLog(log: AuditLogItem) {
  return presentAuditActivity({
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
}

export function AdminAuditLogView({ initialData }: AdminAuditLogViewProps) {
  const [logs, setLogs] = useState<AuditLogItem[]>(initialData.items)
  const [pagination, setPagination] = useState(initialData.pagination)
  const [actionFilter, setActionFilter] =
    useState<AuditActionFilterValue>('all')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedLog, setSelectedLog] = useState<AuditLogItem | null>(null)
  const [copied, setCopied] = useState(false)
  const requestIdRef = useRef(0)

  useEffect(() => {
    return () => {
      requestIdRef.current += 1
    }
  }, [])

  async function fetchLogs(
    targetPage: number,
    targetSearch: string,
    targetAction: AuditActionFilterValue,
  ) {
    const requestId = ++requestIdRef.current
    setIsLoading(true)
    setError(null)
    try {
      const result = await listAuditLogsFn({
        data: {
          page: targetPage,
          limit: pagination.limit,
          search: targetSearch.trim() ? targetSearch.trim() : null,
          action: targetAction === 'all' ? null : targetAction,
        },
      })
      if (requestId !== requestIdRef.current) return
      setLogs(result.items)
      setPagination(result.pagination)
    } catch {
      if (requestId !== requestIdRef.current) return
      setError('Aktivitas tidak dapat dimuat. Silakan coba lagi.')
    } finally {
      if (requestId === requestIdRef.current) setIsLoading(false)
    }
  }

  function handleSearchSubmit(event: { preventDefault(): void }) {
    event.preventDefault()
    void fetchLogs(1, searchInput, actionFilter)
    setSearch(searchInput)
  }

  function handleActionChange(nextAction: string) {
    const action = AUDIT_ACTION_FILTER_OPTIONS.find(
      (option) => option.value === nextAction,
    )
    if (action === undefined) return
    setActionFilter(action.value)
    void fetchLogs(1, search, action.value)
  }

  function handleRetry() {
    void fetchLogs(pagination.page, search, actionFilter)
  }

  async function handleCopy() {
    if (selectedLog === null) return
    const json = JSON.stringify(presentLog(selectedLog).technical, null, 2)
    try {
      await navigator.clipboard.writeText(json)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  const selectedPresentation =
    selectedLog === null ? null : presentLog(selectedLog)
  const page = Math.min(
    Math.max(1, pagination.page),
    Math.max(1, pagination.totalPages),
  )

  const renderRows = () => {
    if (logs.length === 0) {
      return (
        <AdminTableState
          colSpan={5}
          testId={error === null ? 'admin-audit-empty' : undefined}
          title={
            isLoading
              ? 'Memuat aktivitas...'
              : 'Tidak ada aktivitas yang ditemukan.'
          }
        />
      )
    }

    return logs.map((log) => {
      const presentation = presentLog(log)
      return (
        <TableRow key={log.id} data-testid="admin-audit-row">
          <TableCell className="whitespace-nowrap text-[12px] tabular-nums text-admin-muted">
            {formatAdminDateTime(log.createdAt)}
          </TableCell>
          <TableCell>
            <div className="flex min-w-0 items-center gap-2">
              <UserAvatar
                user={{
                  name: presentation.actorLabel,
                  image: log.adminImage,
                }}
                className="h-6 w-6 text-[10px]"
              />
              <span className="block max-w-40 truncate text-[13px] text-admin-text">
                {presentation.actorLabel}
              </span>
            </div>
          </TableCell>
          <TableCell>
            <span className="text-[13px] font-medium text-admin-text">
              {presentation.actionLabel}
            </span>
          </TableCell>
          <TableCell>
            <span className="block max-w-64 truncate text-[13px] text-admin-muted">
              {presentation.targetLabel}
            </span>
          </TableCell>
          <TableCell className="text-right">
            <AdminButton
              variant="ghost"
              size="sm"
              aria-label="Lihat detail"
              data-testid="admin-audit-detail-button"
              disabled={isLoading}
              className="w-8 px-0"
              onClick={() => {
                setSelectedLog(log)
                setCopied(false)
              }}
            >
              <HugeiconsIcon
                icon={EyeIcon}
                size={16}
                strokeWidth={1.75}
                aria-hidden="true"
              />
            </AdminButton>
          </TableCell>
        </TableRow>
      )
    })
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader title="Log Aktivitas" />

      <AdminToolbar>
        <form onSubmit={handleSearchSubmit} className="min-w-0 md:flex-1">
          <AdminSearchField
            data-testid="admin-audit-search"
            aria-label="Cari administrator atau target"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Cari administrator atau target..."
          />
        </form>
        <AdminToolbarGroup>
          <AdminSelect
            aria-label="Filter aktivitas"
            data-testid="admin-audit-action-filter"
            value={actionFilter}
            disabled={isLoading}
            onChange={(event) => handleActionChange(event.target.value)}
          >
            {AUDIT_ACTION_FILTER_OPTIONS.map((option) => (
              <NativeSelectOption key={option.value} value={option.value}>
                {option.label}
              </NativeSelectOption>
            ))}
          </AdminSelect>
        </AdminToolbarGroup>
      </AdminToolbar>

      <div
        data-testid="admin-audit-table"
        aria-busy={isLoading}
        className="overflow-hidden rounded-lg border border-admin-border"
      >
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-40">Waktu</TableHead>
              <TableHead className="w-48">Administrator</TableHead>
              <TableHead>Aktivitas</TableHead>
              <TableHead>Target</TableHead>
              <TableHead className="w-16 text-right">
                <span className="sr-only">Detail</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>{renderRows()}</TableBody>
        </Table>

        {error !== null && (
          <AdminNotice
            tone="error"
            role="alert"
            testId="admin-audit-error"
            action={
              <AdminButton
                variant="ghost"
                size="sm"
                data-testid="admin-audit-retry"
                onClick={handleRetry}
              >
                Coba lagi
              </AdminButton>
            }
          >
            {error}
          </AdminNotice>
        )}

        <div className="border-t border-admin-border">
          <TablePagination
            ariaLabel="Navigasi aktivitas"
            page={page}
            totalPages={Math.max(1, pagination.totalPages)}
            total={pagination.total}
            pageSize={pagination.limit}
            disabled={isLoading}
            onPageChange={(next) => void fetchLogs(next, search, actionFilter)}
          />
        </div>
      </div>

      <Dialog
        open={selectedLog !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedLog(null)
            setCopied(false)
          }
        }}
      >
        <AdminDialogContent
          data-testid="admin-audit-dialog"
          className="max-w-lg"
        >
          <DialogHeader>
            <AdminDialogTitle>Detail aktivitas</AdminDialogTitle>
            <AdminDialogDescription>
              {selectedPresentation?.actionLabel} ·{' '}
              {formatAdminDateTime(selectedLog?.createdAt ?? null)}
            </AdminDialogDescription>
          </DialogHeader>

          {selectedPresentation !== null && (
            <div className="space-y-4">
              <dl className="space-y-3 text-[13px]">
                <div>
                  <dt className="text-admin-muted">Administrator</dt>
                  <dd
                    data-testid="admin-audit-detail-value"
                    className="font-medium text-admin-text"
                  >
                    {selectedPresentation.actorLabel}
                  </dd>
                </div>
                <div>
                  <dt className="text-admin-muted">Target</dt>
                  <dd
                    data-testid="admin-audit-detail-value"
                    className="font-medium text-admin-text"
                  >
                    {selectedPresentation.targetLabel}
                  </dd>
                </div>
                {selectedPresentation.details.map((item) => (
                  <div key={item.label}>
                    <dt className="text-admin-muted">{item.label}</dt>
                    <dd
                      data-testid="admin-audit-detail-value"
                      className="font-medium text-admin-text"
                    >
                      {item.value}
                    </dd>
                  </div>
                ))}
              </dl>

              {selectedLog?.metadataUnreadable === true && (
                <p className="text-[12px] text-admin-muted">
                  Metadata tidak dapat dibaca.
                </p>
              )}

              <Accordion defaultValue={[]}>
                <AccordionItem value="technical">
                  <AccordionTrigger
                    data-testid="admin-audit-technical-trigger"
                    className="text-[13px]"
                  >
                    Informasi teknis
                  </AccordionTrigger>
                  <AccordionPanel>
                    <pre
                      data-testid="admin-audit-technical-json"
                      className="max-h-64 overflow-auto rounded-md border border-admin-border bg-admin-sidebar p-3 font-mono text-[11px] text-admin-text"
                    >
                      {JSON.stringify(selectedPresentation.technical, null, 2)}
                    </pre>
                  </AccordionPanel>
                </AccordionItem>
              </Accordion>
            </div>
          )}

          <DialogFooter className="gap-2">
            <AdminButton
              variant="secondary"
              data-testid="admin-audit-copy"
              onClick={() => void handleCopy()}
            >
              <HugeiconsIcon icon={Copy01Icon} size={14} strokeWidth={1.75} />
              {copied ? 'Tersalin' : 'Salin informasi teknis'}
            </AdminButton>
            <DialogClose asChild>
              <AdminButton variant="secondary">Tutup</AdminButton>
            </DialogClose>
          </DialogFooter>
        </AdminDialogContent>
      </Dialog>
    </div>
  )
}

function AdminAuditLogPage() {
  const loaderData = Route.useLoaderData()
  return <AdminAuditLogView initialData={loaderData.auditData} />
}
