import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { AdminShell } from '../../src/components/admin/AdminShell'

async function renderAdminShellAt(path: string) {
  const rootRoute = createRootRoute({
    component: () => (
      <AdminShell>
        <Outlet />
      </AdminShell>
    ),
  })
  const pageRoutes = ['/admin', '/admin/users', '/admin/credits'].map(
    (pagePath) =>
      createRoute({
        getParentRoute: () => rootRoute,
        path: pagePath,
        component: () => <p>Halaman uji</p>,
      }),
  )
  const router = createRouter({
    routeTree: rootRoute.addChildren(pageRoutes),
    history: createMemoryHistory({ initialEntries: [path] }),
  })
  await router.load()
  render(<RouterProvider router={router} />)
  return router
}

describe('Admin sidebar collapse', () => {
  afterEach(() => {
    cleanup()
  })

  it('starts expanded with visible labels and offers to shrink the sidebar', async () => {
    await renderAdminShellAt('/admin/users')

    expect(
      screen.getByRole('button', { name: 'Perkecil sidebar' }),
    ).toBeTruthy()
    expect(screen.getByTestId('admin-nav-users').textContent).toContain(
      'Pengguna',
    )
  })

  it('shrinks to an icon rail where every page stays reachable by name', async () => {
    await renderAdminShellAt('/admin/users')

    fireEvent.click(screen.getByRole('button', { name: 'Perkecil sidebar' }))

    expect(
      screen.getByRole('button', { name: 'Perbesar sidebar' }),
    ).toBeTruthy()
    expect(screen.queryByText('Pengguna')).toBeNull()
    expect(
      screen.getByRole('link', { name: 'Pengguna' }).getAttribute('href'),
    ).toBe('/admin/users')
    expect(
      screen.getByRole('link', { name: 'Kredit' }).getAttribute('href'),
    ).toBe('/admin/credits')
  })

  it('expands back to full labels from the icon rail', async () => {
    await renderAdminShellAt('/admin')

    fireEvent.click(screen.getByRole('button', { name: 'Perkecil sidebar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Perbesar sidebar' }))

    expect(
      screen.getByRole('button', { name: 'Perkecil sidebar' }),
    ).toBeTruthy()
    expect(screen.getByTestId('admin-nav-users').textContent).toContain(
      'Pengguna',
    )
  })
})
