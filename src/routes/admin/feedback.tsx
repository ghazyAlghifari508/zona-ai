import {
  Attachment01Icon,
  Bug01Icon,
  Idea01Icon,
  Loading03Icon,
  Message01Icon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { createFileRoute } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'
import { AdminButton } from '../../components/admin/AdminButton'
import {
  AdminDialogContent,
  AdminDialogDescription,
  AdminDialogTitle,
} from '../../components/admin/AdminDialog'
import {
  AdminField,
  AdminSelect,
  AdminTextarea,
} from '../../components/admin/AdminFormControls'
import { AdminNotice } from '../../components/admin/AdminNotice'
import { AdminPageHeader } from '../../components/admin/AdminPageHeader'
import { AdminTableState } from '../../components/admin/AdminTableState'
import {
  AdminToolbar,
  AdminToolbarGroup,
} from '../../components/admin/AdminToolbar'
import { TablePagination } from '../../components/admin/TablePagination'
import {
  Dialog,
  DialogClose,
  DialogFooter,
  DialogHeader,
} from '../../components/ui/dialog'
import { NativeSelectOption } from '../../components/ui/native-select'
import { StatusText } from '../../components/ui/StatusText'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table'
import { UserAvatar } from '../../components/ui/UserAvatar'
import { formatAdminDateTime } from '../../lib/admin/format'
import {
  formatFeedbackCategory,
  formatFeedbackStatus,
} from '../../lib/admin/presentation'
import {
  listFeedbackFn,
  updateFeedbackStatusFn,
} from '../../server/functions/feedback'

export const Route = createFileRoute('/admin/feedback')({
  staleTime: 30_000,
  loader: async () => {
    const feedbackData = await listFeedbackFn({
      data: { page: 1, limit: 20 },
    })
    return { feedbackData }
  },
  component: AdminFeedbackPage,
})

export type FeedbackStatus = 'new' | 'in_progress' | 'resolved' | 'rejected'
export type FeedbackType = 'general' | 'feature' | 'bug'

export interface AdminFeedbackItem {
  id: string
  userId: string
  type: string
  title: string
  description: string
  stepsToReproduce?: string | null
  expectedBehavior?: string | null
  actualBehavior?: string | null
  attachmentR2Key?: string | null
  attachmentFileName?: string | null
  attachmentMimeType?: string | null
  attachmentFileSize?: number | null
  status: string
  adminNotes?: string | null
  createdAt: Date | string | null
  updatedAt: Date | string | null
  userName?: string | null
  userEmail?: string | null
  userImage?: string | null
}

export interface AdminFeedbackViewProps {
  initialData: {
    feedback: AdminFeedbackItem[]
    total: number
    page: number
    limit: number
  }
}

function formatFileSize(bytes?: number | null): string {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function isFeedbackStatus(value: string): value is FeedbackStatus {
  return (
    value === 'new' ||
    value === 'in_progress' ||
    value === 'resolved' ||
    value === 'rejected'
  )
}

function categoryIcon(type: string) {
  if (type === 'bug') return Bug01Icon
  if (type === 'feature') return Idea01Icon
  return Message01Icon
}

function CategoryLabel({ type }: { type: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[13px] text-admin-text">
      <HugeiconsIcon
        icon={categoryIcon(type)}
        size={14}
        strokeWidth={1.75}
        aria-hidden="true"
        className="shrink-0 text-admin-muted"
      />
      {formatFeedbackCategory(type)}
    </span>
  )
}

function DetailBlock({
  label,
  children,
}: {
  label: string
  children: ReactNode
}) {
  return (
    <div className="space-y-1.5">
      <h3 className="text-[12px] font-medium text-admin-muted">{label}</h3>
      {children}
    </div>
  )
}

function DetailText({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-md border border-admin-border bg-admin-sidebar p-3 text-[13px] leading-relaxed whitespace-pre-wrap text-admin-text">
      {children}
    </p>
  )
}

export function AdminFeedbackView({ initialData }: AdminFeedbackViewProps) {
  const [feedbackList, setFeedbackList] = useState<AdminFeedbackItem[]>(
    initialData.feedback,
  )
  const [total, setTotal] = useState(initialData.total)
  const [page, setPage] = useState(initialData.page)
  const limit = initialData.limit

  const [statusFilter, setStatusFilter] = useState<FeedbackStatus | 'all'>(
    'all',
  )
  const [typeFilter, setTypeFilter] = useState<FeedbackType | 'all'>('all')
  const [isLoading, setIsLoading] = useState(false)
  const [listError, setListError] = useState<string | null>(null)

  const [selectedItem, setSelectedItem] = useState<AdminFeedbackItem | null>(
    null,
  )
  const [updateStatus, setUpdateStatus] = useState<FeedbackStatus>('new')
  const [adminNotes, setAdminNotes] = useState('')
  const [isUpdating, setIsUpdating] = useState(false)
  const [updateError, setUpdateError] = useState<string | null>(null)

  const fetchFeedback = async (
    targetPage: number,
    targetStatus: FeedbackStatus | 'all',
    targetType: FeedbackType | 'all',
  ) => {
    setIsLoading(true)
    setListError(null)
    try {
      const res = await listFeedbackFn({
        data: {
          page: targetPage,
          limit,
          status: targetStatus,
          type: targetType,
        },
      })
      setFeedbackList(res.feedback)
      setTotal(res.total)
      setPage(res.page)
    } catch {
      setListError('Gagal memuat daftar feedback.')
    } finally {
      setIsLoading(false)
    }
  }

  const handleStatusFilterChange = (newStatus: FeedbackStatus | 'all') => {
    setStatusFilter(newStatus)
    void fetchFeedback(1, newStatus, typeFilter)
  }

  const handleTypeFilterChange = (newType: FeedbackType | 'all') => {
    setTypeFilter(newType)
    void fetchFeedback(1, statusFilter, newType)
  }

  const handleOpenDetail = (item: AdminFeedbackItem) => {
    setSelectedItem(item)
    setUpdateStatus(isFeedbackStatus(item.status) ? item.status : 'new')
    setAdminNotes(item.adminNotes || '')
    setUpdateError(null)
  }

  const handleSaveStatus = async () => {
    if (!selectedItem) return
    setIsUpdating(true)
    setUpdateError(null)
    try {
      await updateFeedbackStatusFn({
        data: {
          feedbackId: selectedItem.id,
          status: updateStatus,
          adminNotes: adminNotes.trim() ? adminNotes.trim() : null,
        },
      })
      const updated = {
        ...selectedItem,
        status: updateStatus,
        adminNotes: adminNotes.trim() ? adminNotes.trim() : null,
      }
      setSelectedItem(updated)
      setFeedbackList((prev) =>
        prev.map((fb) => (fb.id === selectedItem.id ? updated : fb)),
      )
    } catch (err) {
      setUpdateError(
        err instanceof Error
          ? err.message
          : 'Gagal memperbarui status feedback.',
      )
    } finally {
      setIsUpdating(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / limit))
  const hasActiveFilters = statusFilter !== 'all' || typeFilter !== 'all'

  const renderBody = () => {
    if (feedbackList.length === 0) {
      if (isLoading) {
        return <AdminTableState colSpan={7} title="Memuat data feedback..." />
      }
      return hasActiveFilters ? (
        <AdminTableState
          colSpan={7}
          title="Tidak ada feedback yang cocok"
          description="Ubah filter untuk melihat feedback lain."
        />
      ) : (
        <AdminTableState colSpan={7} title="Belum ada feedback" />
      )
    }

    return feedbackList.map((item) => (
      <TableRow key={item.id} data-testid={`admin-feedback-row-${item.id}`}>
        <TableCell className="max-w-md">
          <p className="truncate font-medium text-admin-text">{item.title}</p>
          <p className="truncate text-[12px] text-admin-muted">
            {item.description}
          </p>
        </TableCell>
        <TableCell>
          <div className="flex items-center gap-2.5">
            <UserAvatar
              user={{
                name: item.userName || item.userEmail || 'Pengguna',
                image: item.userImage,
              }}
              className="h-7 w-7 text-[10px]"
            />
            <div className="min-w-0">
              <p className="truncate text-[13px] text-admin-text">
                {item.userName || 'Tanpa nama'}
              </p>
              <p className="truncate text-[12px] text-admin-muted">
                {item.userEmail}
              </p>
            </div>
          </div>
        </TableCell>
        <TableCell className="whitespace-nowrap">
          <CategoryLabel type={item.type} />
        </TableCell>
        <TableCell className="whitespace-nowrap">
          <StatusText tone="default">
            {formatFeedbackStatus(item.status)}
          </StatusText>
        </TableCell>
        <TableCell className="whitespace-nowrap text-[12px] text-admin-muted tabular-nums">
          {formatAdminDateTime(item.createdAt)}
        </TableCell>
        <TableCell className="whitespace-nowrap">
          {item.attachmentR2Key ? (
            <span className="inline-flex items-center gap-1 text-[12px] text-admin-text">
              <HugeiconsIcon
                icon={Attachment01Icon}
                size={14}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span>Ada ({formatFileSize(item.attachmentFileSize)})</span>
            </span>
          ) : (
            <span className="text-[12px] text-admin-muted">—</span>
          )}
        </TableCell>
        <TableCell className="text-right whitespace-nowrap">
          <AdminButton
            variant="secondary"
            size="sm"
            data-testid={`view-feedback-btn-${item.id}`}
            onClick={() => handleOpenDetail(item)}
          >
            Tinjau
          </AdminButton>
        </TableCell>
      </TableRow>
    ))
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader title="Feedback" />

      <AdminToolbar>
        <AdminToolbarGroup>
          <AdminSelect
            aria-label="Filter status"
            data-testid="admin-feedback-status-filter"
            value={statusFilter}
            onChange={(e) =>
              handleStatusFilterChange(e.target.value as FeedbackStatus | 'all')
            }
          >
            <NativeSelectOption value="all">Semua status</NativeSelectOption>
            <NativeSelectOption value="new">Baru</NativeSelectOption>
            <NativeSelectOption value="in_progress">
              Diproses
            </NativeSelectOption>
            <NativeSelectOption value="resolved">Selesai</NativeSelectOption>
            <NativeSelectOption value="rejected">Ditolak</NativeSelectOption>
          </AdminSelect>
          <AdminSelect
            aria-label="Filter kategori"
            data-testid="admin-feedback-type-filter"
            value={typeFilter}
            onChange={(e) =>
              handleTypeFilterChange(e.target.value as FeedbackType | 'all')
            }
          >
            <NativeSelectOption value="all">Semua kategori</NativeSelectOption>
            <NativeSelectOption value="general">Umum</NativeSelectOption>
            <NativeSelectOption value="feature">Saran fitur</NativeSelectOption>
            <NativeSelectOption value="bug">Laporan bug</NativeSelectOption>
          </AdminSelect>
        </AdminToolbarGroup>
      </AdminToolbar>

      <div
        data-testid="admin-feedback-table"
        aria-busy={isLoading}
        className="overflow-hidden rounded-lg border border-admin-border"
      >
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Feedback</TableHead>
              <TableHead>Pengguna</TableHead>
              <TableHead>Kategori</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Waktu</TableHead>
              <TableHead>Lampiran</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">Aksi</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>{renderBody()}</TableBody>
        </Table>

        {listError && (
          <AdminNotice
            tone="error"
            role="alert"
            action={
              <AdminButton
                variant="ghost"
                size="sm"
                data-testid="admin-feedback-retry"
                onClick={() =>
                  void fetchFeedback(page, statusFilter, typeFilter)
                }
              >
                Coba lagi
              </AdminButton>
            }
          >
            {listError}
          </AdminNotice>
        )}

        <div className="border-t border-admin-border">
          <TablePagination
            ariaLabel="Navigasi feedback"
            page={page}
            totalPages={totalPages}
            total={total}
            pageSize={limit}
            disabled={isLoading}
            onPageChange={(next) =>
              void fetchFeedback(next, statusFilter, typeFilter)
            }
          />
        </div>
      </div>

      <Dialog
        open={selectedItem !== null}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedItem(null)
            setUpdateError(null)
          }
        }}
      >
        <AdminDialogContent
          data-testid="feedback-detail-modal"
          className="max-h-[90vh] max-w-2xl overflow-y-auto"
        >
          <DialogHeader>
            {selectedItem && <CategoryLabel type={selectedItem.type} />}
            <AdminDialogTitle>{selectedItem?.title}</AdminDialogTitle>
            <AdminDialogDescription>
              Dilaporkan oleh{' '}
              {selectedItem?.userName || selectedItem?.userEmail} pada{' '}
              {formatAdminDateTime(selectedItem?.createdAt ?? null)}
            </AdminDialogDescription>
          </DialogHeader>

          {selectedItem && (
            <div className="space-y-5 text-[13px]">
              <DetailBlock label="Deskripsi lengkap">
                <DetailText>{selectedItem.description}</DetailText>
              </DetailBlock>

              {selectedItem.stepsToReproduce && (
                <DetailBlock label="Langkah untuk mereproduksi">
                  <DetailText>{selectedItem.stepsToReproduce}</DetailText>
                </DetailBlock>
              )}

              {(selectedItem.expectedBehavior ||
                selectedItem.actualBehavior) && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  {selectedItem.expectedBehavior && (
                    <DetailBlock label="Hasil yang diharapkan">
                      <DetailText>{selectedItem.expectedBehavior}</DetailText>
                    </DetailBlock>
                  )}
                  {selectedItem.actualBehavior && (
                    <DetailBlock label="Hasil yang sebenarnya">
                      <DetailText>{selectedItem.actualBehavior}</DetailText>
                    </DetailBlock>
                  )}
                </div>
              )}

              {selectedItem.attachmentR2Key && (
                <DetailBlock label="Berkas lampiran">
                  <a
                    href={`/api/feedback/attachment?id=${selectedItem.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="feedback-attachment-link"
                    className="inline-flex items-center gap-2 rounded-md border border-admin-border px-3 py-2 text-[13px] font-medium text-admin-accent transition-colors hover:bg-admin-nav-active"
                  >
                    <HugeiconsIcon
                      icon={Attachment01Icon}
                      size={16}
                      strokeWidth={1.75}
                    />
                    <span>
                      {selectedItem.attachmentFileName || 'Buka lampiran'}
                    </span>
                    {selectedItem.attachmentFileSize ? (
                      <span className="text-[12px] text-admin-muted">
                        ({formatFileSize(selectedItem.attachmentFileSize)})
                      </span>
                    ) : null}
                  </a>
                </DetailBlock>
              )}

              <div className="grid gap-4 border-t border-admin-border pt-5 sm:grid-cols-2">
                <AdminField
                  label="Status feedback"
                  htmlFor="update-status-select"
                >
                  <AdminSelect
                    id="update-status-select"
                    value={updateStatus}
                    onChange={(e) =>
                      setUpdateStatus(e.target.value as FeedbackStatus)
                    }
                  >
                    <NativeSelectOption value="new">Baru</NativeSelectOption>
                    <NativeSelectOption value="in_progress">
                      Diproses
                    </NativeSelectOption>
                    <NativeSelectOption value="resolved">
                      Selesai
                    </NativeSelectOption>
                    <NativeSelectOption value="rejected">
                      Ditolak
                    </NativeSelectOption>
                  </AdminSelect>
                </AdminField>
                <div className="sm:col-span-2">
                  <AdminField
                    label="Catatan internal admin (opsional)"
                    htmlFor="admin-notes-textarea"
                  >
                    <AdminTextarea
                      id="admin-notes-textarea"
                      value={adminNotes}
                      onChange={(e) => setAdminNotes(e.target.value)}
                      placeholder="Tulis catatan atau tindakan yang sudah dilakukan..."
                      rows={3}
                    />
                  </AdminField>
                </div>
              </div>

              {updateError && (
                <AdminNotice tone="error" role="alert">
                  {updateError}
                </AdminNotice>
              )}
            </div>
          )}

          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <AdminButton variant="secondary">Tutup</AdminButton>
            </DialogClose>
            <AdminButton
              variant="primary"
              disabled={isUpdating}
              onClick={handleSaveStatus}
            >
              {isUpdating && (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={14}
                  className="animate-spin"
                />
              )}
              <span>Simpan perubahan</span>
            </AdminButton>
          </DialogFooter>
        </AdminDialogContent>
      </Dialog>
    </div>
  )
}

function AdminFeedbackPage() {
  const loaderData = Route.useLoaderData()
  return <AdminFeedbackView initialData={loaderData.feedbackData} />
}
