import { Cancel01Icon, Menu01Icon } from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { useState } from 'react'
import { BrandLogo } from '../ui/BrandLogo'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from '../ui/sheet'
import { AdminSidebar } from './AdminSidebar'

interface AdminShellProps {
  children: React.ReactNode
}

export function AdminShell({ children }: AdminShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)

  return (
    <div
      data-testid="admin-shell"
      className="admin-theme flex min-h-dvh bg-admin-canvas text-admin-text"
    >
      <aside
        className={`sticky top-0 hidden h-dvh shrink-0 overflow-hidden border-r border-admin-border bg-admin-sidebar transition-[width] duration-200 ease-out motion-reduce:transition-none md:block ${
          sidebarCollapsed ? 'w-[76px]' : 'w-56'
        }`}
      >
        <AdminSidebar
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((value) => !value)}
        />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
          <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-admin-border bg-admin-canvas px-4 md:hidden">
            <SheetTrigger asChild>
              <button
                type="button"
                data-testid="admin-mobile-menu-toggle"
                className="flex h-9 w-9 items-center justify-center rounded-md text-admin-text transition-colors hover:bg-admin-nav-active"
                aria-label="Buka menu navigasi admin"
              >
                <HugeiconsIcon icon={Menu01Icon} size={20} strokeWidth={1.75} />
              </button>
            </SheetTrigger>
            <BrandLogo alt="" size={22} />
            <span className="text-[15px] font-semibold tracking-[-0.02em] text-admin-text">
              ZonaLLM
            </span>
          </header>

          <SheetContent
            side="left"
            data-testid="admin-mobile-drawer"
            className="admin-theme w-60 max-w-[85vw] border-admin-border bg-admin-sidebar text-admin-text"
          >
            <SheetTitle className="sr-only">Menu navigasi admin</SheetTitle>
            <SheetDescription className="sr-only">
              Pilih halaman admin yang ingin dibuka.
            </SheetDescription>
            <SheetClose asChild>
              <button
                type="button"
                data-testid="admin-mobile-drawer-close"
                className="absolute top-3 right-3 z-10 flex h-8 w-8 items-center justify-center rounded-md text-admin-muted transition-colors hover:bg-admin-nav-active hover:text-admin-text"
                aria-label="Tutup menu navigasi"
              >
                <HugeiconsIcon
                  icon={Cancel01Icon}
                  size={16}
                  strokeWidth={1.75}
                />
              </button>
            </SheetClose>
            <AdminSidebar onClose={() => setMobileMenuOpen(false)} />
          </SheetContent>
        </Sheet>

        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 md:py-8 xl:px-8">
          {children}
        </main>
      </div>
    </div>
  )
}
