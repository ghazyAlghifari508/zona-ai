import { Loading03Icon, Refresh01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { AdminButton } from '../../components/admin/AdminButton'
import {
  AdminDialogContent,
  AdminDialogDescription,
  AdminDialogTitle,
} from '../../components/admin/AdminDialog'
import {
  AdminField,
  AdminInput,
  AdminSelect,
  AdminTextarea,
} from '../../components/admin/AdminFormControls'
import { AdminNotice } from '../../components/admin/AdminNotice'
import { AdminPageHeader } from '../../components/admin/AdminPageHeader'
import {
  AdminRowMenu,
  AdminRowMenuItem,
} from '../../components/admin/AdminRowMenu'
import { AdminTableState } from '../../components/admin/AdminTableState'
import {
  AdminSearchField,
  AdminToolbar,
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
import {
  type CreditAdjustmentMode,
  canSubmitCreditAdjustment,
  parseCreditAmountInput,
  projectCreditBalance,
} from '../../lib/admin/credit-adjustment'
import { formatAdminDateTime, formatAdminNumber } from '../../lib/admin/format'
import { formatUserRole } from '../../lib/admin/presentation'
import { getPlanById, type PlanId } from '../../lib/pricing/plans'
import { getAdminDashboardMetricsFn } from '../../server/functions/admin-dashboard'
import {
  adjustUserCreditsFn,
  listUserCreditsFn,
  resetDevCreditsFn,
} from '../../server/functions/credits'

export const Route = createFileRoute('/admin/credits')({
  staleTime: 30_000,
  loader: async () => {
    const [creditsData, metrics] = await Promise.all([
      listUserCreditsFn({ data: { page: 1, limit: 20 } }),
      getAdminDashboardMetricsFn(),
    ])
    return {
      creditsData,
      summary: {
        totalCredits: metrics.totalCreditsInCirculation,
        totalTransactions: metrics.totalCreditTransactions,
      },
    }
  },
  component: AdminCreditsPage,
})

export interface AdminCreditUserItem {
  id: string
  name: string | null
  email: string
  image: string | null
  credits: number | null
  planId: PlanId
  role: string
  banned?: boolean | null
  createdAt: Date | string | null
  updatedAt: Date | string | null
}

export interface AdminCreditsSummary {
  totalCredits: number
  totalTransactions: number
}

export interface AdminCreditsViewProps {
  initialData: {
    users: AdminCreditUserItem[]
    total: number
    page: number
    limit: number
  }
  summary: AdminCreditsSummary
  devResetEnabled: boolean
}

type Notice = { tone: 'success' | 'error'; text: string } | null

const COLUMN_COUNT = 5

function CreditUserSummary({ user }: { user: AdminCreditUserItem }) {
  return (
    <div className="rounded-md border border-admin-border bg-admin-sidebar p-3">
      <p className="font-medium text-admin-text">{user.name || 'Tanpa nama'}</p>
      <p className="text-[12px] text-admin-muted">{user.email}</p>
    </div>
  )
}

function amountHint(
  mode: CreditAdjustmentMode,
  raw: string,
  amount: number | null,
): string | undefined {
  if (raw.trim() !== '' && amount === null) {
    return 'Masukkan angka bulat 0 atau lebih.'
  }
  if (amount === 0 && mode !== 'set') {
    return 'Masukkan jumlah lebih dari 0.'
  }
  return undefined
}

function formatDelta(delta: number): string {
  if (delta === 0) return '0'
  const sign = delta > 0 ? '+' : '-'
  return `${sign}${formatAdminNumber(Math.abs(delta))}`
}

export function AdminCreditsView({
  initialData,
  summary,
  devResetEnabled,
}: AdminCreditsViewProps) {
  const [users, setUsers] = useState<AdminCreditUserItem[]>(initialData.users)
  const [total, setTotal] = useState(initialData.total)
  const [page, setPage] = useState(initialData.page)
  const limit = initialData.limit

  const [search, setSearch] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [notice, setNotice] = useState<Notice>(null)

  const [adjustTargetUser, setAdjustTargetUser] =
    useState<AdminCreditUserItem | null>(null)
  const [adjustMode, setAdjustMode] = useState<CreditAdjustmentMode>('add')
  const [adjustAmountInput, setAdjustAmountInput] = useState('100')
  const [adjustReason, setAdjustReason] = useState('')
  const [isSubmittingAdjust, setIsSubmittingAdjust] = useState(false)
  const [adjustError, setAdjustError] = useState<string | null>(null)

  const [resetTargetUser, setResetTargetUser] =
    useState<AdminCreditUserItem | null>(null)
  const [isResetting, setIsResetting] = useState(false)
  const resetAllocation = resetTargetUser
    ? getPlanById(resetTargetUser.planId).credits
    : null

  const fetchUsers = async (targetPage: number, targetSearch: string) => {
    setIsLoading(true)
    setListError(null)
    try {
      const res = await listUserCreditsFn({
        data: {
          page: targetPage,
          limit,
          search: targetSearch.trim() ? targetSearch.trim() : null,
        },
      })
      setUsers(res.users)
      setTotal(res.total)
      setPage(res.page)
    } catch {
      setListError('Gagal memuat data saldo kredit pengguna.')
    } finally {
      setIsLoading(false)
    }
  }

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    void fetchUsers(1, search)
  }

  const openAdjustDialog = (user: AdminCreditUserItem) => {
    setAdjustTargetUser(user)
    setAdjustMode('add')
    setAdjustAmountInput('100')
    setAdjustReason('')
    setAdjustError(null)
  }

  const closeAdjustDialog = () => {
    setAdjustTargetUser(null)
    setAdjustReason('')
    setAdjustAmountInput('100')
    setAdjustError(null)
  }

  const adjustAmount = parseCreditAmountInput(adjustAmountInput)
  const canSubmitAdjust = canSubmitCreditAdjustment(adjustMode, adjustAmount)
  const currentBalance = adjustTargetUser?.credits ?? 0
  const projectedBalance = projectCreditBalance({
    current: currentBalance,
    mode: adjustMode,
    amount: adjustAmount ?? 0,
  })
  const isDeductClamped =
    adjustMode === 'deduct' &&
    adjustAmount !== null &&
    currentBalance - adjustAmount < 0

  const handleAdjustConfirm = async () => {
    if (!adjustTargetUser || adjustAmount === null || !canSubmitAdjust) return
    setIsSubmittingAdjust(true)
    setAdjustError(null)
    try {
      const res = await adjustUserCreditsFn({
        data: {
          userId: adjustTargetUser.id,
          mode: adjustMode,
          amount: adjustAmount,
          reason: adjustReason.trim() ? adjustReason.trim() : null,
        },
      })
      const name = adjustTargetUser.name || adjustTargetUser.email
      setUsers((prev) =>
        prev.map((u) =>
          u.id === adjustTargetUser.id ? { ...u, credits: res.newBalance } : u,
        ),
      )
      setNotice({
        tone: 'success',
        text: `Saldo untuk ${name} berhasil disesuaikan menjadi ${formatAdminNumber(res.newBalance)} kredit.`,
      })
      closeAdjustDialog()
    } catch (err) {
      setAdjustError(
        err instanceof Error ? err.message : 'Gagal menyesuaikan saldo kredit.',
      )
    } finally {
      setIsSubmittingAdjust(false)
    }
  }

  const handleResetConfirm = async () => {
    if (!resetTargetUser) return
    setIsResetting(true)
    setNotice(null)
    try {
      const res = await resetDevCreditsFn({
        data: { targetUserId: resetTargetUser.id },
      })
      const name = resetTargetUser.name || resetTargetUser.email
      setUsers((prev) =>
        prev.map((u) =>
          u.id === resetTargetUser.id ? { ...u, credits: res.newBalance } : u,
        ),
      )
      setNotice({
        tone: 'success',
        text: `Saldo dev untuk ${name} direset ke ${formatAdminNumber(res.newBalance)} kredit.`,
      })
      setResetTargetUser(null)
    } catch (err) {
      setResetTargetUser(null)
      setNotice({
        tone: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Reset saldo dev gagal (hanya tersedia di lingkungan pengembangan).',
      })
    } finally {
      setIsResetting(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / limit))

  const renderBody = () => {
    if (users.length === 0) {
      if (isLoading) {
        return (
          <AdminTableState
            colSpan={COLUMN_COUNT}
            title="Memuat data saldo..."
          />
        )
      }
      if (search.trim() !== '') {
        return (
          <AdminTableState
            colSpan={COLUMN_COUNT}
            title="Tidak ada pengguna yang cocok"
            description="Coba nama atau email lain."
          />
        )
      }
      return (
        <AdminTableState colSpan={COLUMN_COUNT} title="Belum ada pengguna" />
      )
    }

    return users.map((user) => (
      <TableRow key={user.id}>
        <TableCell>
          <div className="flex items-center gap-3">
            <UserAvatar
              user={{ name: user.name || user.email, image: user.image }}
              className="h-8 w-8 text-[11px]"
            />
            <div className="min-w-0">
              <p className="truncate font-medium text-admin-text">
                {user.name || 'Tanpa nama'}
              </p>
              <p className="truncate text-[12px] text-admin-muted">
                {user.email}
              </p>
            </div>
          </div>
        </TableCell>
        <TableCell className="whitespace-nowrap">
          <StatusText tone="default">{formatUserRole(user.role)}</StatusText>
        </TableCell>
        <TableCell className="text-right whitespace-nowrap tabular-nums font-medium text-admin-text">
          {formatAdminNumber(user.credits ?? 0)}
        </TableCell>
        <TableCell className="whitespace-nowrap text-[12px] text-admin-muted tabular-nums">
          {formatAdminDateTime(user.updatedAt || user.createdAt)}
        </TableCell>
        <TableCell className="text-right whitespace-nowrap">
          <div className="inline-flex items-center justify-end gap-1">
            <AdminButton
              variant="secondary"
              size="sm"
              data-testid={`adjust-credits-btn-${user.id}`}
              onClick={() => openAdjustDialog(user)}
            >
              Sesuaikan saldo
            </AdminButton>
            {devResetEnabled ? (
              <AdminRowMenu label={`Aksi untuk ${user.name || user.email}`}>
                <AdminRowMenuItem
                  data-testid={`reset-credits-btn-${user.id}`}
                  onSelect={() => setResetTargetUser(user)}
                >
                  <HugeiconsIcon
                    icon={Refresh01Icon}
                    size={14}
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  Reset ke {getPlanById(user.planId).credits} (dev)
                </AdminRowMenuItem>
              </AdminRowMenu>
            ) : null}
          </div>
        </TableCell>
      </TableRow>
    ))
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader title="Kredit" />

      <dl className="grid grid-cols-2 gap-x-6 border-y border-admin-border py-4 md:max-w-xl">
        <div>
          <dt className="text-[13px] text-admin-muted">Total saldo kredit</dt>
          <dd
            data-testid="admin-credits-summary-total"
            className="mt-1 text-[22px] leading-none font-semibold tracking-tight text-admin-text tabular-nums"
          >
            {formatAdminNumber(summary.totalCredits)}
          </dd>
        </div>
        <div>
          <dt className="text-[13px] text-admin-muted">Transaksi kredit</dt>
          <dd
            data-testid="admin-credits-summary-transactions"
            className="mt-1 text-[22px] leading-none font-semibold tracking-tight text-admin-text tabular-nums"
          >
            {formatAdminNumber(summary.totalTransactions)}
          </dd>
        </div>
      </dl>

      {notice && (
        <AdminNotice
          tone={notice.tone}
          role={notice.tone === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </AdminNotice>
      )}

      <AdminToolbar>
        <form onSubmit={handleSearchSubmit} className="min-w-0 md:flex-1">
          <AdminSearchField
            aria-label="Cari pengguna"
            data-testid="admin-credits-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari pengguna..."
          />
        </form>
      </AdminToolbar>

      <div
        data-testid="admin-credits-table"
        aria-busy={isLoading}
        className="overflow-hidden rounded-lg border border-admin-border"
      >
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Pengguna</TableHead>
              <TableHead>Peran</TableHead>
              <TableHead className="text-right">Saldo kredit</TableHead>
              <TableHead>Terakhir diperbarui</TableHead>
              <TableHead className="text-right">Aksi</TableHead>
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
                data-testid="admin-credits-retry"
                onClick={() => void fetchUsers(page, search)}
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
            ariaLabel="Navigasi kredit pengguna"
            page={page}
            totalPages={totalPages}
            total={total}
            pageSize={limit}
            disabled={isLoading}
            onPageChange={(next) => void fetchUsers(next, search)}
          />
        </div>
      </div>

      <Dialog
        open={adjustTargetUser !== null}
        onOpenChange={(open) => {
          if (!open) closeAdjustDialog()
        }}
      >
        <AdminDialogContent
          data-testid="adjust-credits-dialog"
          className="max-w-md"
        >
          <DialogHeader>
            <AdminDialogTitle>Sesuaikan saldo kredit</AdminDialogTitle>
            <AdminDialogDescription>
              Perubahan langsung berlaku dan dicatat di log aktivitas.
            </AdminDialogDescription>
          </DialogHeader>

          {adjustTargetUser && (
            <div className="space-y-4 text-[13px]">
              <CreditUserSummary user={adjustTargetUser} />

              <div className="grid gap-4 sm:grid-cols-2">
                <AdminField
                  label="Mode penyesuaian"
                  htmlFor="adjust-credits-mode-select"
                >
                  <AdminSelect
                    id="adjust-credits-mode-select"
                    data-testid="adjust-credits-mode-select"
                    value={adjustMode}
                    onChange={(e) =>
                      setAdjustMode(e.target.value as CreditAdjustmentMode)
                    }
                  >
                    <NativeSelectOption value="add">
                      Tambah saldo
                    </NativeSelectOption>
                    <NativeSelectOption value="deduct">
                      Kurangi saldo
                    </NativeSelectOption>
                    <NativeSelectOption value="set">
                      Tetapkan saldo baru
                    </NativeSelectOption>
                  </AdminSelect>
                </AdminField>

                <AdminField
                  label="Jumlah kredit"
                  htmlFor="adjust-credits-amount-input"
                  error={amountHint(
                    adjustMode,
                    adjustAmountInput,
                    adjustAmount,
                  )}
                >
                  <AdminInput
                    id="adjust-credits-amount-input"
                    data-testid="adjust-credits-amount-input"
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    value={adjustAmountInput}
                    onChange={(e) => setAdjustAmountInput(e.target.value)}
                  />
                </AdminField>
              </div>

              <dl className="space-y-2 rounded-md border border-admin-border p-3">
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-admin-muted">Saldo saat ini</dt>
                  <dd className="tabular-nums text-admin-text">
                    {formatAdminNumber(currentBalance)} kredit
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-admin-muted">Perubahan</dt>
                  <dd className="tabular-nums text-admin-text">
                    {canSubmitAdjust
                      ? formatDelta(projectedBalance - currentBalance)
                      : '—'}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4 border-t border-admin-border pt-2">
                  <dt className="font-medium text-admin-text">Saldo akhir</dt>
                  <dd className="font-semibold tabular-nums text-admin-text">
                    <span data-testid="adjust-credits-projected">
                      {canSubmitAdjust
                        ? formatAdminNumber(projectedBalance)
                        : '—'}
                    </span>
                    {canSubmitAdjust ? ' kredit' : null}
                  </dd>
                </div>
              </dl>
              {isDeductClamped && (
                <p className="text-[12px] text-admin-muted">
                  Saldo tidak dapat kurang dari 0.
                </p>
              )}

              <AdminField
                label="Alasan (opsional)"
                htmlFor="adjust-credits-reason-input"
              >
                <AdminTextarea
                  id="adjust-credits-reason-input"
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder="Misal: kompensasi gangguan layanan"
                  rows={2}
                />
              </AdminField>

              {adjustError && (
                <AdminNotice tone="error" role="alert">
                  {adjustError}
                </AdminNotice>
              )}
            </div>
          )}

          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <AdminButton variant="secondary">Batal</AdminButton>
            </DialogClose>
            <AdminButton
              variant="primary"
              disabled={isSubmittingAdjust || !canSubmitAdjust}
              onClick={handleAdjustConfirm}
            >
              {isSubmittingAdjust && (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={14}
                  className="animate-spin"
                />
              )}
              <span>Terapkan saldo</span>
            </AdminButton>
          </DialogFooter>
        </AdminDialogContent>
      </Dialog>

      <Dialog
        open={resetTargetUser !== null}
        onOpenChange={(open) => {
          if (!open && !isResetting) setResetTargetUser(null)
        }}
      >
        <AdminDialogContent className="max-w-md">
          <DialogHeader>
            <AdminDialogTitle>
              Reset saldo ke {resetAllocation} kredit
            </AdminDialogTitle>
            <AdminDialogDescription>
              Saldo akun ini akan diatur ulang ke alokasi kredit paket
              efektifnya saat reset. Fitur ini hanya tersedia di lingkungan
              pengembangan.
            </AdminDialogDescription>
          </DialogHeader>

          {resetTargetUser && <CreditUserSummary user={resetTargetUser} />}

          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <AdminButton variant="secondary" disabled={isResetting}>
                Batal
              </AdminButton>
            </DialogClose>
            <AdminButton
              variant="danger"
              data-testid="confirm-reset-credits-btn"
              disabled={isResetting}
              onClick={() => void handleResetConfirm()}
            >
              {isResetting && (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={14}
                  className="animate-spin"
                />
              )}
              <span>Reset saldo</span>
            </AdminButton>
          </DialogFooter>
        </AdminDialogContent>
      </Dialog>
    </div>
  )
}

function AdminCreditsPage() {
  const loaderData = Route.useLoaderData()
  return (
    <AdminCreditsView
      initialData={loaderData.creditsData}
      summary={loaderData.summary}
      devResetEnabled={!import.meta.env.PROD}
    />
  )
}
