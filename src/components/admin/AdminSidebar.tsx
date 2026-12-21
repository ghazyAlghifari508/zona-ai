import {
  ArrowLeft01Icon,
  Clock01Icon,
  Coins01Icon,
  CpuIcon,
  DashboardSquare01Icon,
  Invoice01Icon,
  Message01Icon,
  SidebarLeft01Icon,
  SidebarRight01Icon,
  UserGroupIcon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { Link } from '@tanstack/react-router'
import { cn } from '@/lib/utils'
import { BrandLogo } from '../ui/BrandLogo'

interface AdminSidebarProps {
  onClose?: () => void
  collapsed?: boolean
  onToggleCollapse?: () => void
}

export interface NavItem {
  name: string
  to: string
  icon: typeof DashboardSquare01Icon
  testId: string
  exact?: boolean
}

export const ADMIN_NAV_ITEMS: NavItem[] = [
  {
    name: 'Ringkasan',
    to: '/admin',
    icon: DashboardSquare01Icon,
    testId: 'admin-nav-overview',
    exact: true,
  },
  {
    name: 'Pengguna',
    to: '/admin/users',
    icon: UserGroupIcon,
    testId: 'admin-nav-users',
  },
  {
    name: 'Model AI',
    to: '/admin/models',
    icon: CpuIcon,
    testId: 'admin-nav-models',
  },
  {
    name: 'Feedback',
    to: '/admin/feedback',
    icon: Message01Icon,
    testId: 'admin-nav-feedback',
  },
  {
    name: 'Kredit',
    to: '/admin/credits',
    icon: Coins01Icon,
    testId: 'admin-nav-credits',
  },
  {
    name: 'Pembayaran',
    to: '/admin/payments',
    icon: Invoice01Icon,
    testId: 'admin-nav-payments',
  },
  {
    name: 'Log Aktivitas',
    to: '/admin/audit-log',
    icon: Clock01Icon,
    testId: 'admin-nav-audit-log',
  },
]

const WORKSPACE_LABEL = 'Kembali ke Workspace'

const linkBaseClassName =
  'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors'

export function AdminSidebar({
  onClose,
  collapsed = false,
  onToggleCollapse,
}: AdminSidebarProps) {
  const handleNavClick = () => {
    onClose?.()
  }

  const collapseToggle = onToggleCollapse ? (
    <button
      type="button"
      data-testid="admin-sidebar-collapse"
      aria-label={collapsed ? 'Perbesar sidebar' : 'Perkecil sidebar'}
      onClick={onToggleCollapse}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-admin-muted transition-colors hover:bg-admin-nav-active hover:text-admin-text"
    >
      <HugeiconsIcon
        icon={collapsed ? SidebarRight01Icon : SidebarLeft01Icon}
        size={18}
        strokeWidth={1.75}
        aria-hidden="true"
      />
    </button>
  ) : null

  return (
    <div
      data-testid="admin-sidebar"
      className="flex h-full min-h-0 w-full flex-col bg-admin-sidebar select-none"
    >
      {collapsed ? (
        <div className="flex h-14 shrink-0 items-center justify-center px-2">
          {collapseToggle}
        </div>
      ) : (
        <div className="flex h-14 shrink-0 items-center gap-2.5 px-4">
          <BrandLogo alt="" size={24} />
          <span className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-[-0.02em] text-admin-text">
            ZonaLLM
          </span>
          {collapseToggle}
        </div>
      )}

      <nav
        aria-label="Navigasi admin"
        className="zona-scroll min-h-0 flex-1 overflow-y-auto p-2"
      >
        <ul className="flex flex-col gap-0.5">
          {ADMIN_NAV_ITEMS.map((item) => (
            <li key={item.to}>
              <Link
                to={item.to}
                preload="intent"
                data-testid={item.testId}
                aria-label={collapsed ? item.name : undefined}
                title={collapsed ? item.name : undefined}
                onClick={handleNavClick}
                activeOptions={{ exact: item.exact }}
                activeProps={{
                  className: 'bg-admin-nav-active text-admin-text',
                }}
                inactiveProps={{
                  className:
                    'text-admin-muted hover:bg-admin-nav-active/60 hover:text-admin-text',
                }}
                className={cn(
                  linkBaseClassName,
                  collapsed && 'justify-center px-0',
                )}
              >
                <HugeiconsIcon
                  icon={item.icon}
                  size={16}
                  strokeWidth={1.75}
                  aria-hidden="true"
                  className="shrink-0"
                />
                {!collapsed && <span>{item.name}</span>}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="shrink-0 border-t border-admin-border p-2">
        <Link
          to="/"
          data-testid="admin-back-workspace"
          aria-label={collapsed ? WORKSPACE_LABEL : undefined}
          title={collapsed ? WORKSPACE_LABEL : undefined}
          onClick={handleNavClick}
          className={cn(
            linkBaseClassName,
            'text-admin-muted hover:bg-admin-nav-active/60 hover:text-admin-text',
            collapsed && 'justify-center px-0',
          )}
        >
          <HugeiconsIcon
            icon={ArrowLeft01Icon}
            size={16}
            strokeWidth={1.75}
            aria-hidden="true"
            className="shrink-0"
          />
          {!collapsed && <span>{WORKSPACE_LABEL}</span>}
        </Link>
      </div>
    </div>
  )
}
