import { Loading03Icon } from '@hugeicons/core-free-icons'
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
  AdminRowMenuSeparator,
} from '../../components/admin/AdminRowMenu'
import { AdminTableState } from '../../components/admin/AdminTableState'
import {
  AdminSearchField,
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
import { formatAdminDate, formatAdminNumber } from '../../lib/admin/format'
import { formatUserBlocked, formatUserRole } from '../../lib/admin/presentation'
import { resolveUserListState } from '../../lib/admin/user-list-state'
import { isProtectedAdminAccount } from '../../lib/admin/user-protection'
import { getPlanById } from '../../lib/pricing/plans'
import { verifyAdminAccessFn } from '../../server/functions/admin-auth'
import {
  grantAdminProFn,
  resolveAdminGrantTargetFn,
  revokeAdminProFn,
} from '../../server/functions/admin-entitlement'
import {
  banUserFn,
  deleteUserFn,
  listUsersFn,
  unbanUserFn,
} from '../../server/functions/admin-users'
import { getCachedAdminUser } from '../admin'

export const Route = createFileRoute('/admin/users')({
  staleTime: 30_000,
  loader: async () => {
    let currentAdmin = getCachedAdminUser()
    const [authResult, usersData] = await Promise.all([
      currentAdmin
        ? Promise.resolve({ user: currentAdmin })
        : verifyAdminAccessFn(),
      listUsersFn({ data: { page: 1, limit: 20 } }),
    ])
    if (!currentAdmin) {
      currentAdmin = authResult.user
    }
    return {
      currentAdmin,
      usersData,
    }
  },
  component: AdminUsersPage,
})

export interface AdminUserItem {
  id: string
  name: string | null
  email: string
  emailVerified?: boolean | null
  image: string | null
  credits: number | null
  role: string
  banned: boolean | null
  banReason?: string | null
  banExpires?: Date | string | null
  createdAt: Date | string | null
  updatedAt: Date | string | null
}

export interface AdminUsersViewProps {
  initialData: {
    users: AdminUserItem[]
    total: number
    page: number
    limit: number
  }
  currentAdminId?: string
}

type RoleFilter = 'all' | 'admin' | 'user'
type StatusFilter = 'all' | 'active' | 'banned'

export function AdminUsersView({
  initialData,
  currentAdminId,
}: AdminUsersViewProps) {
  const [users, setUsers] = useState<AdminUserItem[]>(initialData.users)
  const [total, setTotal] = useState(initialData.total)
  const [page, setPage] = useState(initialData.page)
  const limit = initialData.limit

  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [isLoading, setIsLoading] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const [banTargetUser, setBanTargetUser] = useState<AdminUserItem | null>(null)
  const [banReason, setBanReason] = useState('')
  const [banExpires, setBanExpires] = useState('')
  const [isSubmittingBan, setIsSubmittingBan] = useState(false)

  const [unbanTargetUser, setUnbanTargetUser] = useState<AdminUserItem | null>(
    null,
  )
  const [isSubmittingUnban, setIsSubmittingUnban] = useState(false)

  const [deleteTargetUser, setDeleteTargetUser] =
    useState<AdminUserItem | null>(null)
  const [isSubmittingDelete, setIsSubmittingDelete] = useState(false)

  const [grantMode, setGrantMode] = useState<'grant' | 'revoke' | null>(null)
  const [grantTargetUser, setGrantTargetUser] = useState<AdminUserItem | null>(
    null,
  )
  const [grantConfirmEmail, setGrantConfirmEmail] = useState('')
  const [grantTargetState, setGrantTargetState] = useState<{
    effectivePlanId: string
    hasLiveGrant: boolean
  } | null>(null)
  const [grantLookupError, setGrantLookupError] = useState<string | null>(null)
  const [isSubmittingGrant, setIsSubmittingGrant] = useState(false)
  const [grantNotice, setGrantNotice] = useState<string | null>(null)

  const fetchUsers = async (
    targetPage: number,
    targetSearch: string,
    targetRole: RoleFilter,
    targetStatus: StatusFilter,
  ) => {
    setIsLoading(true)
    setListError(null)
    try {
      const res = await listUsersFn({
        data: {
          page: targetPage,
          limit,
          search: targetSearch.trim() ? targetSearch.trim() : null,
          role: targetRole,
          status: targetStatus,
        },
      })
      setUsers(res.users)
      setTotal(res.total)
      setPage(res.page)
    } catch {
      setListError('Gagal memuat daftar pengguna.')
    } finally {
      setIsLoading(false)
    }
  }

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    void fetchUsers(1, search, roleFilter, statusFilter)
  }

  const handleRoleChange = (newRole: RoleFilter) => {
    setRoleFilter(newRole)
    void fetchUsers(1, search, newRole, statusFilter)
  }

  const handleStatusChange = (newStatus: StatusFilter) => {
    setStatusFilter(newStatus)
    void fetchUsers(1, search, roleFilter, newStatus)
  }

  const handleResetFilters = () => {
    setSearch('')
    setRoleFilter('all')
    setStatusFilter('all')
    void fetchUsers(1, '', 'all', 'all')
  }

  const handleBanConfirm = async () => {
    if (!banTargetUser) return
    setIsSubmittingBan(true)
    setActionError(null)
    try {
      await banUserFn({
        data: {
          userId: banTargetUser.id,
          reason: banReason.trim() ? banReason.trim() : null,
          expiresAt: banExpires.trim()
            ? new Date(banExpires).toISOString()
            : null,
        },
      })
      setBanTargetUser(null)
      setBanReason('')
      setBanExpires('')
      await fetchUsers(page, search, roleFilter, statusFilter)
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Gagal memblokir pengguna.',
      )
    } finally {
      setIsSubmittingBan(false)
    }
  }

  const handleUnbanConfirm = async () => {
    if (!unbanTargetUser) return
    setIsSubmittingUnban(true)
    setActionError(null)
    try {
      await unbanUserFn({
        data: {
          userId: unbanTargetUser.id,
        },
      })
      setUnbanTargetUser(null)
      await fetchUsers(page, search, roleFilter, statusFilter)
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Gagal membuka blokir pengguna.',
      )
    } finally {
      setIsSubmittingUnban(false)
    }
  }

  const handleDeleteConfirm = async () => {
    if (!deleteTargetUser) return
    setIsSubmittingDelete(true)
    setActionError(null)
    try {
      await deleteUserFn({
        data: {
          userId: deleteTargetUser.id,
        },
      })
      setDeleteTargetUser(null)
      await fetchUsers(page, search, roleFilter, statusFilter)
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Gagal menghapus pengguna.',
      )
    } finally {
      setIsSubmittingDelete(false)
    }
  }

  const openGrantDialog = async (
    user: AdminUserItem,
    mode: 'grant' | 'revoke',
  ) => {
    setGrantMode(mode)
    setGrantTargetUser(user)
    setGrantConfirmEmail('')
    setGrantTargetState(null)
    setGrantLookupError(null)
    setActionError(null)
    setGrantNotice(null)
    try {
      const preview = await resolveAdminGrantTargetFn({
        data: { targetEmail: user.email },
      })
      if (preview.userId !== user.id) {
        setGrantLookupError('Email target tidak cocok dengan pengguna ini.')
        return
      }
      setGrantTargetState({
        effectivePlanId: preview.effectivePlanId,
        hasLiveGrant: preview.hasLiveGrant,
      })
    } catch (err) {
      setGrantLookupError(
        err instanceof Error ? err.message : 'Gagal memverifikasi akun target.',
      )
    }
  }

  const closeGrantDialog = () => {
    setGrantMode(null)
    setGrantTargetUser(null)
    setGrantConfirmEmail('')
    setGrantTargetState(null)
    setGrantLookupError(null)
  }

  const handleGrantConfirm = async () => {
    if (!grantTargetUser || grantMode === null) return
    if (
      grantConfirmEmail.trim().toLowerCase() !==
      grantTargetUser.email.trim().toLowerCase()
    ) {
      setGrantLookupError('Ketik ulang email target persis untuk konfirmasi.')
      return
    }
    setIsSubmittingGrant(true)
    setGrantLookupError(null)
    try {
      if (grantMode === 'grant') {
        const result = await grantAdminProFn({
          data: { targetEmail: grantTargetUser.email },
        })
        setGrantNotice(
          result.changed
            ? `Pro permanen diberikan ke ${result.email} dengan saldo minimal ${getPlanById('pro').credits} kredit.`
            : `Hibah Pro permanen sudah aktif untuk ${result.email}; tidak ada perubahan.`,
        )
      } else {
        const result = await revokeAdminProFn({
          data: { targetEmail: grantTargetUser.email },
        })
        setGrantNotice(
          result.revoked
            ? `Hibah Pro dicabut dari ${result.email}. Paket efektif: ${result.effectivePlanId}.`
            : `Tidak ada hibah Pro aktif untuk ${result.email}.`,
        )
      }
      closeGrantDialog()
      await fetchUsers(page, search, roleFilter, statusFilter)
    } catch (err) {
      setGrantLookupError(
        err instanceof Error ? err.message : 'Operasi hibah Pro gagal.',
      )
    } finally {
      setIsSubmittingGrant(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / limit))
  const hasActiveFilters =
    search.trim() !== '' || roleFilter !== 'all' || statusFilter !== 'all'
  const listState = resolveUserListState({
    rowCount: users.length,
    isLoading,
    hasError: listError !== null,
    hasActiveFilters,
  })

  const renderBody = () => {
    if (listState === 'loading') {
      return <AdminTableState colSpan={6} title="Memuat data pengguna..." />
    }
    if (listState === 'error') {
      return (
        <AdminTableState
          colSpan={6}
          role="alert"
          testId="admin-users-error"
          title="Gagal memuat daftar pengguna."
          description="Periksa koneksi, lalu coba lagi."
          action={
            <AdminButton
              variant="secondary"
              size="sm"
              data-testid="admin-users-retry"
              onClick={() =>
                void fetchUsers(page, search, roleFilter, statusFilter)
              }
            >
              Coba lagi
            </AdminButton>
          }
        />
      )
    }
    if (listState === 'no-match') {
      return (
        <AdminTableState
          colSpan={6}
          title="Tidak ada pengguna yang cocok"
          description="Coba kata kunci lain atau hapus filter."
          action={
            <AdminButton
              variant="secondary"
              size="sm"
              data-testid="admin-users-reset-filters"
              onClick={handleResetFilters}
            >
              Hapus filter
            </AdminButton>
          }
        />
      )
    }
    if (listState === 'empty') {
      return <AdminTableState colSpan={6} title="Belum ada pengguna" />
    }
    return users.map((user) => {
      const isProtected = isProtectedAdminAccount(
        currentAdminId,
        user.id,
        user.role,
      )
      const displayName = user.name || 'Tanpa Nama'
      return (
        <TableRow key={user.id}>
          <TableCell>
            <div className="flex items-center gap-3">
              <UserAvatar
                user={{
                  name: user.name || user.email,
                  image: user.image,
                }}
                className="h-8 w-8 text-[11px]"
              />
              <div className="min-w-0">
                <p className="truncate font-medium text-admin-text">
                  {displayName}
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
          <TableCell className="whitespace-nowrap">
            <StatusText tone={user.banned ? 'danger' : 'neutral'}>
              {formatUserBlocked(user.banned)}
            </StatusText>
          </TableCell>
          <TableCell className="text-right whitespace-nowrap tabular-nums text-admin-text">
            {formatAdminNumber(user.credits ?? 0)}
          </TableCell>
          <TableCell className="whitespace-nowrap text-[12px] text-admin-muted">
            {formatAdminDate(user.createdAt)}
          </TableCell>
          <TableCell className="w-12 text-right">
            <AdminRowMenu
              label={`Aksi untuk ${displayName}`}
              testId={`user-actions-${user.id}`}
              title={
                isProtected
                  ? 'Akun sendiri dan akun admin dilindungi dari pemblokiran dan penghapusan.'
                  : undefined
              }
            >
              {user.banned ? (
                <AdminRowMenuItem
                  data-testid={`unban-user-btn-${user.id}`}
                  onSelect={() => setUnbanTargetUser(user)}
                >
                  Buka blokir
                </AdminRowMenuItem>
              ) : (
                <AdminRowMenuItem
                  disabled={isProtected}
                  title={
                    isProtected
                      ? 'Akun sendiri dan akun admin dilindungi dari pemblokiran.'
                      : undefined
                  }
                  data-testid={`ban-user-btn-${user.id}`}
                  onSelect={() => setBanTargetUser(user)}
                >
                  Blokir akun
                </AdminRowMenuItem>
              )}
              <AdminRowMenuSeparator />
              <AdminRowMenuItem
                data-testid={`grant-pro-btn-${user.id}`}
                onSelect={() => void openGrantDialog(user, 'grant')}
              >
                Beri Pro permanen
              </AdminRowMenuItem>
              <AdminRowMenuItem
                data-testid={`revoke-pro-btn-${user.id}`}
                onSelect={() => void openGrantDialog(user, 'revoke')}
              >
                Cabut hibah Pro
              </AdminRowMenuItem>
              <AdminRowMenuSeparator />
              <AdminRowMenuItem
                destructive
                disabled={isProtected}
                title={
                  isProtected
                    ? 'Akun sendiri dan akun admin dilindungi dari penghapusan.'
                    : undefined
                }
                data-testid={`delete-user-btn-${user.id}`}
                onSelect={() => setDeleteTargetUser(user)}
              >
                Hapus pengguna
              </AdminRowMenuItem>
            </AdminRowMenu>
          </TableCell>
        </TableRow>
      )
    })
  }

  return (
    <div className="space-y-5">
      <AdminPageHeader title="Pengguna" />

      {actionError && (
        <AdminNotice tone="error" role="alert">
          {actionError}
        </AdminNotice>
      )}
      {grantNotice && (
        <AdminNotice tone="success" testId="admin-grant-notice">
          {grantNotice}
        </AdminNotice>
      )}

      <AdminToolbar>
        <form onSubmit={handleSearchSubmit} className="min-w-0 md:flex-1">
          <AdminSearchField
            data-testid="admin-users-search"
            aria-label="Cari pengguna"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama atau email..."
          />
        </form>
        <AdminToolbarGroup>
          <AdminSelect
            aria-label="Filter peran"
            data-testid="admin-users-role-filter"
            value={roleFilter}
            onChange={(e) => handleRoleChange(e.target.value as RoleFilter)}
          >
            <option value="all">Semua peran</option>
            <option value="user">User</option>
            <option value="admin">Admin</option>
          </AdminSelect>
          <AdminSelect
            aria-label="Filter status"
            data-testid="admin-users-status-filter"
            value={statusFilter}
            onChange={(e) => handleStatusChange(e.target.value as StatusFilter)}
          >
            <option value="all">Semua status</option>
            <option value="active">Aktif</option>
            <option value="banned">Diblokir</option>
          </AdminSelect>
        </AdminToolbarGroup>
      </AdminToolbar>

      <div
        aria-busy={isLoading}
        className="overflow-hidden rounded-lg border border-admin-border"
      >
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>Pengguna</TableHead>
              <TableHead>Peran</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Saldo kredit</TableHead>
              <TableHead>Bergabung</TableHead>
              <TableHead className="w-12 text-right">
                <span className="sr-only">Aksi</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>{renderBody()}</TableBody>
        </Table>

        {listError && listState === 'rows' ? (
          <AdminNotice
            tone="error"
            role="alert"
            action={
              <AdminButton
                variant="ghost"
                size="sm"
                data-testid="admin-users-retry"
                onClick={() =>
                  void fetchUsers(page, search, roleFilter, statusFilter)
                }
              >
                Coba lagi
              </AdminButton>
            }
          >
            {listError}
          </AdminNotice>
        ) : null}

        <div className="border-t border-admin-border">
          <TablePagination
            ariaLabel="Navigasi pengguna"
            page={page}
            totalPages={totalPages}
            total={total}
            pageSize={limit}
            disabled={isLoading}
            onPageChange={(next) =>
              void fetchUsers(next, search, roleFilter, statusFilter)
            }
          />
        </div>
      </div>

      <Dialog
        open={banTargetUser !== null}
        onOpenChange={(open) => {
          if (!open) {
            setBanTargetUser(null)
            setBanReason('')
            setBanExpires('')
          }
        }}
      >
        <AdminDialogContent className="max-w-md">
          <DialogHeader>
            <AdminDialogTitle>Blokir akun pengguna</AdminDialogTitle>
            <AdminDialogDescription>
              Pengguna tidak dapat masuk atau menggunakan ZonaLLM selama
              diblokir.
            </AdminDialogDescription>
          </DialogHeader>

          {banTargetUser && (
            <div className="space-y-4 text-[13px]">
              <UserSummary user={banTargetUser} />
              <AdminField label="Alasan pemblokiran" htmlFor="ban-reason-input">
                <AdminTextarea
                  id="ban-reason-input"
                  value={banReason}
                  onChange={(e) => setBanReason(e.target.value)}
                  placeholder="Misal: Pelanggaran ketentuan penggunaan"
                  rows={3}
                />
              </AdminField>
              <AdminField
                label="Batas waktu (opsional)"
                htmlFor="ban-expires-input"
                hint="Kosongkan jika pemblokiran bersifat permanen."
              >
                <AdminInput
                  id="ban-expires-input"
                  type="datetime-local"
                  value={banExpires}
                  onChange={(e) => setBanExpires(e.target.value)}
                />
              </AdminField>
            </div>
          )}

          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <AdminButton variant="secondary">Batal</AdminButton>
            </DialogClose>
            <AdminButton
              variant="danger"
              disabled={isSubmittingBan}
              onClick={handleBanConfirm}
            >
              {isSubmittingBan && (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={14}
                  className="animate-spin"
                />
              )}
              <span>Blokir akun</span>
            </AdminButton>
          </DialogFooter>
        </AdminDialogContent>
      </Dialog>

      <Dialog
        open={unbanTargetUser !== null}
        onOpenChange={(open) => {
          if (!open) setUnbanTargetUser(null)
        }}
      >
        <AdminDialogContent className="max-w-md">
          <DialogHeader>
            <AdminDialogTitle>Buka blokir pengguna</AdminDialogTitle>
            <AdminDialogDescription>
              Pengguna dapat kembali masuk dan menggunakan ZonaLLM.
            </AdminDialogDescription>
          </DialogHeader>

          {unbanTargetUser && <UserSummary user={unbanTargetUser} />}

          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <AdminButton variant="secondary">Batal</AdminButton>
            </DialogClose>
            <AdminButton
              variant="primary"
              disabled={isSubmittingUnban}
              onClick={handleUnbanConfirm}
            >
              {isSubmittingUnban && (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={14}
                  className="animate-spin"
                />
              )}
              <span>Buka blokir</span>
            </AdminButton>
          </DialogFooter>
        </AdminDialogContent>
      </Dialog>

      <Dialog
        open={deleteTargetUser !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTargetUser(null)
        }}
      >
        <AdminDialogContent
          data-testid="admin-delete-user-modal"
          className="max-w-md"
        >
          <DialogHeader>
            <AdminDialogTitle>Hapus pengguna permanen</AdminDialogTitle>
            <AdminDialogDescription>
              Akun ini akan dihapus dari ZonaLLM. Tindakan ini tidak dapat
              dibatalkan.
            </AdminDialogDescription>
          </DialogHeader>

          {deleteTargetUser && (
            <div className="space-y-2">
              <UserSummary user={deleteTargetUser} />
              <p className="text-[12px] text-coral">
                Seluruh riwayat percakapan, sesi, dan data akun akan dihapus
                permanen dari basis data.
              </p>
            </div>
          )}

          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <AdminButton variant="secondary">Batal</AdminButton>
            </DialogClose>
            <AdminButton
              variant="danger"
              data-testid="confirm-delete-user-btn"
              disabled={isSubmittingDelete}
              onClick={handleDeleteConfirm}
            >
              {isSubmittingDelete && (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={14}
                  className="animate-spin"
                />
              )}
              <span>Hapus pengguna</span>
            </AdminButton>
          </DialogFooter>
        </AdminDialogContent>
      </Dialog>

      <Dialog
        open={grantMode !== null && grantTargetUser !== null}
        onOpenChange={(open) => {
          if (!open) closeGrantDialog()
        }}
      >
        <AdminDialogContent
          data-testid="admin-grant-pro-modal"
          className="max-w-md"
        >
          <DialogHeader>
            <AdminDialogTitle>
              {grantMode === 'grant' ? 'Beri Pro permanen' : 'Cabut hibah Pro'}
            </AdminDialogTitle>
            <AdminDialogDescription>
              {grantMode === 'grant'
                ? `Memberikan akses Pro permanen sampai dicabut. Hibah baru memastikan saldo minimal ${getPlanById('pro').credits} kredit. Peran dan paket berbayar tidak diubah.`
                : 'Mencabut hibah Pro. Paket efektif kembali ke paket berbayar atau Free.'}
            </AdminDialogDescription>
          </DialogHeader>

          {grantTargetUser && (
            <div className="space-y-3 text-[13px]">
              <UserSummary user={grantTargetUser} />
              {grantTargetState && (
                <p className="text-[12px] text-admin-muted">
                  Paket efektif saat ini: {grantTargetState.effectivePlanId}
                  {grantTargetState.hasLiveGrant
                    ? ' · hibah Pro aktif'
                    : ' · belum ada hibah Pro'}
                </p>
              )}
              {grantLookupError && (
                <p role="alert" className="text-[12px] text-coral">
                  {grantLookupError}
                </p>
              )}
              <AdminField
                label="Konfirmasi email target"
                htmlFor="grant-confirm-email-input"
                hint="Ketik ulang email target persis untuk melanjutkan."
              >
                <AdminInput
                  id="grant-confirm-email-input"
                  data-testid="admin-grant-confirm-email"
                  value={grantConfirmEmail}
                  onChange={(e) => setGrantConfirmEmail(e.target.value)}
                  autoComplete="off"
                />
              </AdminField>
            </div>
          )}

          <DialogFooter className="gap-2">
            <DialogClose asChild>
              <AdminButton variant="secondary">Batal</AdminButton>
            </DialogClose>
            <AdminButton
              variant={grantMode === 'revoke' ? 'danger' : 'primary'}
              data-testid="admin-grant-confirm-btn"
              disabled={isSubmittingGrant || grantTargetState === null}
              onClick={() => void handleGrantConfirm()}
            >
              {isSubmittingGrant && (
                <HugeiconsIcon
                  icon={Loading03Icon}
                  size={14}
                  className="animate-spin"
                />
              )}
              <span>
                {grantMode === 'grant'
                  ? 'Beri Pro permanen'
                  : 'Cabut hibah Pro'}
              </span>
            </AdminButton>
          </DialogFooter>
        </AdminDialogContent>
      </Dialog>
    </div>
  )
}

function UserSummary({ user }: { user: AdminUserItem }) {
  return (
    <div className="rounded-md border border-admin-border bg-admin-sidebar p-3">
      <p className="font-medium text-admin-text">{user.name || 'Tanpa Nama'}</p>
      <p className="text-[12px] text-admin-muted">{user.email}</p>
    </div>
  )
}

function AdminUsersPage() {
  const loaderData = Route.useLoaderData()
  return (
    <AdminUsersView
      initialData={loaderData.usersData}
      currentAdminId={loaderData.currentAdmin.id}
    />
  )
}
