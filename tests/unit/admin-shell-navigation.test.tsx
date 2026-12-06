import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { AdminShell } from '../../src/components/admin/AdminShell'

const ADMIN_PAGE_PATHS = [
  '/',
  '/admin',
  '/admin/users',
  '/admin/models',
  '/admin/feedback',
  '/admin/credits',
  '/admin/audit-log',
]

const DRAWER_NAME = 'Menu navigasi admin'

async function renderAdminShellAt(path: string) {
  const rootRoute = createRootRoute({
    component: () => (
      <AdminShell>
        <Outlet />
      </AdminShell>
    ),
  })
  const pageRoutes = ADMIN_PAGE_PATHS.map((pagePath) =>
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

describe('Admin shell navigation', () => {
  afterEach(() => {
    cleanup()
  })

  it('marks the open admin page as the current page', async () => {
    await renderAdminShellAt('/admin/users')

    const usersLink = await screen.findByTestId('admin-nav-users')
    expect(usersLink.getAttribute('aria-current')).toBe('page')
    expect(
      screen.getByTestId('admin-nav-overview').getAttribute('aria-current'),
    ).toBeNull()
  })

  it('opens the mobile navigation as a dialog named for admin navigation', async () => {
    await renderAdminShellAt('/admin')

    fireEvent.click(screen.getByTestId('admin-mobile-menu-toggle'))

    expect(await screen.findByRole('dialog', { name: DRAWER_NAME })).toBeTruthy()
  })

  it('moves focus into the drawer and returns it to the toggle when Escape closes it', async () => {
    await renderAdminShellAt('/admin')
    const toggle = screen.getByTestId('admin-mobile-menu-toggle')
    fireEvent.click(toggle)
    const drawer = await screen.findByRole('dialog', { name: DRAWER_NAME })

    await waitFor(() =>
      expect(drawer.contains(document.activeElement)).toBe(true),
    )
    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: 'Escape',
    })

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(document.activeElement).toBe(toggle))
  })

  it('opens the chosen admin page from the drawer and closes the drawer', async () => {
    const router = await renderAdminShellAt('/admin')
    fireEvent.click(screen.getByTestId('admin-mobile-menu-toggle'))
    const drawer = await screen.findByRole('dialog', { name: DRAWER_NAME })

    fireEvent.click(within(drawer).getByTestId('admin-nav-credits'))

    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/admin/credits'),
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})
