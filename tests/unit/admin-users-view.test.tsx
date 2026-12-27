import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  type AdminUserItem,
  AdminUsersView,
} from '../../src/routes/admin/users'

const listUsers = vi.fn()
const banUser = vi.fn()
const unbanUser = vi.fn()
const deleteUser = vi.fn()
const resolveGrantTarget = vi.fn()
const grantAdminPro = vi.fn()
const revokeAdminPro = vi.fn()

vi.mock('../../src/server/functions/admin-users', () => ({
  listUsersFn: (...args: unknown[]) => listUsers(...args),
  banUserFn: (...args: unknown[]) => banUser(...args),
  unbanUserFn: (...args: unknown[]) => unbanUser(...args),
  deleteUserFn: (...args: unknown[]) => deleteUser(...args),
}))

vi.mock('../../src/server/functions/admin-auth', () => ({
  verifyAdminAccessFn: vi.fn(),
}))

vi.mock('../../src/server/functions/admin-entitlement', () => ({
  grantAdminProFn: (...args: unknown[]) => grantAdminPro(...args),
  revokeAdminProFn: (...args: unknown[]) => revokeAdminPro(...args),
  resolveAdminGrantTargetFn: (...args: unknown[]) =>
    resolveGrantTarget(...args),
}))

vi.mock('../../src/routes/admin', () => ({
  getCachedAdminUser: () => null,
}))

const adminUser: AdminUserItem = {
  id: 'admin-1',
  name: 'Admin Uji',
  email: 'admin@zona.test',
  image: null,
  credits: 100,
  role: 'admin',
  banned: false,
  createdAt: '2026-01-02T00:00:00Z',
  updatedAt: null,
}

const memberUser: AdminUserItem = {
  id: 'user-2',
  name: 'Budi Santoso',
  email: 'budi@zona.test',
  image: null,
  credits: 20,
  role: 'user',
  banned: false,
  createdAt: '2026-02-03T00:00:00Z',
  updatedAt: null,
}

function renderUsers(users: AdminUserItem[] = [memberUser]) {
  return render(
    <AdminUsersView
      initialData={{ users, total: users.length, page: 1, limit: 20 }}
      currentAdminId="admin-1"
    />,
  )
}

function openRowMenu(name: string) {
  const trigger = screen.getByRole('button', { name: `Aksi untuk ${name}` })
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
  fireEvent.click(trigger)
}

function submitSearch(value: string) {
  const input = screen.getByTestId('admin-users-search')
  fireEvent.change(input, { target: { value } })
  fireEvent.submit(input.closest('form') ?? input)
}

beforeEach(() => {
  listUsers.mockReset()
  banUser.mockReset()
  unbanUser.mockReset()
  deleteUser.mockReset()
  resolveGrantTarget.mockReset()
  grantAdminPro.mockReset()
  revokeAdminPro.mockReset()
  banUser.mockResolvedValue({ success: true })
  deleteUser.mockResolvedValue({ success: true })
})

afterEach(() => {
  cleanup()
})

describe('AdminUsersView', () => {
  it('shows a no-match state with a reset action when a search finds nobody', async () => {
    listUsers.mockResolvedValue({ users: [], total: 0, page: 1, limit: 20 })
    renderUsers()

    submitSearch('tidak-ada')

    await waitFor(() =>
      expect(screen.getByText('Tidak ada pengguna yang cocok')).toBeTruthy(),
    )
    expect(screen.queryByText('Gagal memuat daftar pengguna.')).toBeNull()

    fireEvent.click(screen.getByTestId('admin-users-reset-filters'))

    await waitFor(() =>
      expect(listUsers).toHaveBeenLastCalledWith({
        data: { page: 1, limit: 20, search: null, role: 'all', status: 'all' },
      }),
    )
  })

  it('separates a network failure from an empty result and retries the same query', async () => {
    listUsers.mockRejectedValueOnce(new Error('network down'))
    listUsers.mockResolvedValueOnce({
      users: [memberUser],
      total: 1,
      page: 1,
      limit: 20,
    })
    renderUsers()

    submitSearch('budi')

    await waitFor(() =>
      expect(screen.getByText('Gagal memuat daftar pengguna.')).toBeTruthy(),
    )
    expect(screen.queryByText('Tidak ada pengguna yang cocok')).toBeNull()

    fireEvent.click(screen.getByTestId('admin-users-retry'))

    await waitFor(() => expect(screen.getByText('Budi Santoso')).toBeTruthy())
    expect(listUsers).toHaveBeenLastCalledWith({
      data: { page: 1, limit: 20, search: 'budi', role: 'all', status: 'all' },
    })
  })

  it('asks for confirmation before blocking an account', async () => {
    renderUsers()

    openRowMenu('Budi Santoso')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Blokir akun' }))

    expect(screen.getByText('Blokir akun pengguna')).toBeTruthy()
    expect(banUser).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Blokir akun' }))

    await waitFor(() =>
      expect(banUser).toHaveBeenCalledWith({
        data: { userId: 'user-2', reason: null, expiresAt: null },
      }),
    )
  })

  it('asks for confirmation before permanently deleting an account', async () => {
    renderUsers()

    openRowMenu('Budi Santoso')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hapus pengguna' }))

    expect(screen.getByTestId('admin-delete-user-modal')).toBeTruthy()
    expect(deleteUser).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('confirm-delete-user-btn'))

    await waitFor(() =>
      expect(deleteUser).toHaveBeenCalledWith({ data: { userId: 'user-2' } }),
    )
  })

  it('keeps the signed-in admin row menu reachable while locking destructive items', () => {
    renderUsers([adminUser])

    const trigger = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Aksi untuk Admin Uji',
    })
    expect(trigger.disabled).toBe(false)
    expect(trigger.getAttribute('title')).toContain('dilindungi')

    openRowMenu('Admin Uji')
    const banItem = screen.getByTestId('ban-user-btn-admin-1')
    expect(banItem.getAttribute('aria-disabled')).toBe('true')
    const deleteItem = screen.getByTestId('delete-user-btn-admin-1')
    expect(deleteItem.getAttribute('aria-disabled')).toBe('true')

    const grantItem = screen.getByTestId('grant-pro-btn-admin-1')
    expect(grantItem.getAttribute('aria-disabled')).not.toBe('true')
    expect(
      screen
        .getByTestId('revoke-pro-btn-admin-1')
        .getAttribute('aria-disabled'),
    ).not.toBe('true')
  })

  it('protects another administrator independent of their email', () => {
    renderUsers([
      { ...adminUser, id: 'admin-2', email: 'another@example.test' },
    ])

    const trigger = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Aksi untuk Admin Uji',
    })
    expect(trigger.disabled).toBe(false)

    openRowMenu('Admin Uji')
    expect(
      screen.getByTestId('ban-user-btn-admin-2').getAttribute('aria-disabled'),
    ).toBe('true')
    expect(
      screen
        .getByTestId('delete-user-btn-admin-2')
        .getAttribute('aria-disabled'),
    ).toBe('true')
    expect(
      screen.getByTestId('grant-pro-btn-admin-2').getAttribute('aria-disabled'),
    ).not.toBe('true')
  })

  it('shows and confirms the Pro credit allocation for the admin’s own row', async () => {
    resolveGrantTarget.mockResolvedValue({
      userId: 'admin-1',
      email: 'admin@zona.test',
      hasLiveGrant: false,
      storedPlanId: 'free',
      effectivePlanId: 'free',
      trialActive: false,
    })
    grantAdminPro.mockResolvedValue({
      changed: true,
      email: adminUser.email,
      effectivePlanId: 'pro',
    })
    listUsers.mockResolvedValue({
      users: [{ ...adminUser, credits: 2000 }],
      total: 1,
      page: 1,
      limit: 20,
    })
    renderUsers([adminUser])

    openRowMenu('Admin Uji')
    fireEvent.click(screen.getByTestId('grant-pro-btn-admin-1'))

    await waitFor(() =>
      expect(resolveGrantTarget).toHaveBeenCalledWith({
        data: { targetEmail: 'admin@zona.test' },
      }),
    )
    const dialog = await screen.findByTestId('admin-grant-pro-modal')
    expect(dialog.textContent).toContain('2000')
    fireEvent.change(screen.getByTestId('admin-grant-confirm-email'), {
      target: { value: adminUser.email },
    })
    fireEvent.click(screen.getByTestId('admin-grant-confirm-btn'))

    await waitFor(() =>
      expect(grantAdminPro).toHaveBeenCalledWith({
        data: { targetEmail: adminUser.email },
      }),
    )
    expect((await screen.findByTestId('admin-grant-notice')).textContent).toContain('2000')
    expect(listUsers).toHaveBeenCalledTimes(1)
  })

  it('permits unblocking a protected admin while keeping deletion disabled', async () => {
    unbanUser.mockResolvedValue({ success: true })
    listUsers.mockResolvedValue({
      users: [adminUser],
      total: 1,
      page: 1,
      limit: 20,
    })
    renderUsers([{ ...adminUser, id: 'admin-2', banned: true }])

    openRowMenu('Admin Uji')
    fireEvent.click(screen.getByRole('menuitem', { name: 'Hapus pengguna' }))
    expect(screen.queryByTestId('admin-delete-user-modal')).toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Buka blokir' }))
    fireEvent.click(screen.getByRole('button', { name: 'Buka blokir' }))

    await waitFor(() =>
      expect(unbanUser).toHaveBeenCalledWith({ data: { userId: 'admin-2' } }),
    )
  })
})
