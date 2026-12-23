// Adapted from shadcn-admin's Sidebar and Header (MIT).
import { useEffect, useRef, useState } from 'react'
import { Outlet, useRouterState } from '@tanstack/react-router'
import { PanelLeft, UserRound, X } from 'lucide-react'
import { webHref } from '@openmera/client/lib/auth/login-redirect'
import { BrandLogo } from '@openmera/ui/components/brand-logo'
import { ThemeSwitcher } from '@openmera/ui/components/theme-switcher'
import { Button, ButtonLink } from '@openmera/ui/components/ui/beui/button/base'
import * as Dialog from '@openmera/ui/components/ui/dialog'
import { Tooltip } from '@openmera/ui/components/ui/beui/tooltip'
import { cn } from '@openmera/ui/lib/utils'
import { AdminNavigation, AdminSidebarBrand, AdminSidebarFooter } from '@/layouts/admin-navigation'

export function AdminShell() {
  const business = useRouterState({
    select: (state) =>
      ['/providers', '/logical-models', '/credit-prices', '/credits'].some((path) =>
        state.location.pathname.replace(/\/$/, '').endsWith(path),
      ),
  })
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const desktopTrigger = useRef<HTMLButtonElement>(null)
  const toggleLabel = collapsed ? '展开导航' : '收起导航'

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 48rem)')
    const closeMobileNavigation = () => {
      if (desktop.matches) setMobileOpen(false)
    }
    desktop.addEventListener('change', closeMobileNavigation)
    return () => desktop.removeEventListener('change', closeMobileNavigation)
  }, [])

  return (
    <div
      data-admin-root={business ? true : undefined}
      className="flex h-dvh overflow-hidden bg-admin-surface text-sm text-foreground"
    >
      <a
        href="#admin-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-popover focus:px-4 focus:py-2 focus:shadow-dropdown"
      >
        跳到主要内容
      </a>
      <aside
        id="admin-desktop-navigation"
        className={cn(
          'hidden min-h-0 shrink-0 flex-col bg-shell md:flex',
          collapsed ? 'w-16' : 'w-60',
          business && 'admin-sidebar',
          business && collapsed && 'is-collapsed',
        )}
      >
        <AdminSidebarBrand collapsed={collapsed} />
        <AdminNavigation collapsed={collapsed} />
        <AdminSidebarFooter collapsed={collapsed} />
        {business && (
          <div className="flex flex-wrap justify-center gap-1 pb-2">
            <Button
              aria-label={toggleLabel}
              variant="ghost"
              size="icon"
              aria-expanded={!collapsed}
              onClick={() => setCollapsed(!collapsed)}
            >
              <PanelLeft className="size-3.5" />
            </Button>
            <ThemeSwitcher compact />
            <ButtonLink href={webHref('/account')} aria-label="账户" variant="ghost" size="icon">
              <UserRound className="size-3.5" />
            </ButtonLink>
          </div>
        )}
      </aside>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header
          className={cn(
            'flex h-14 shrink-0 items-center gap-3 border-b border-admin-line px-4 sm:px-6 lg:px-8',
            business && 'md:hidden',
          )}
        >
          <Tooltip content={toggleLabel} side="bottom">
            <Button
              ref={desktopTrigger}
              variant="outline"
              size="icon"
              className="hidden md:inline-flex"
              aria-label={toggleLabel}
              aria-expanded={!collapsed}
              aria-controls="admin-desktop-navigation"
              onClick={() => setCollapsed((value) => !value)}
            >
              <PanelLeft className="size-3.5" aria-hidden />
            </Button>
          </Tooltip>
          <Dialog.Root open={mobileOpen} onOpenChange={setMobileOpen}>
            <Dialog.Trigger asChild>
              <Button variant="outline" size="icon" aria-label="打开后台导航" className="md:hidden">
                <PanelLeft className="size-3.5" aria-hidden />
              </Button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/50 md:hidden" />
              <Dialog.Content
                className="fixed inset-y-0 start-0 z-[101] flex w-[min(17rem,85vw)] flex-col border-e border-border bg-shell text-foreground shadow-panel md:hidden"
                aria-describedby={undefined}
                onCloseAutoFocus={(event) => {
                  const trigger = desktopTrigger.current
                  if (trigger?.offsetWidth) {
                    event.preventDefault()
                    trigger.focus()
                  }
                }}
              >
                <div className="flex h-14 shrink-0 items-center justify-between px-4">
                  <Dialog.Title className="sr-only">后台导航</Dialog.Title>
                  <BrandLogo />
                  <Dialog.Close asChild>
                    <Button variant="ghost" size="icon" aria-label="关闭导航">
                      <X className="size-3.5" aria-hidden />
                    </Button>
                  </Dialog.Close>
                </div>
                <AdminNavigation close={() => setMobileOpen(false)} />
                <AdminSidebarFooter />
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          <span className="h-4 w-px bg-border" aria-hidden />
          <span className="font-medium">管理后台</span>
          <div className="ms-auto flex items-center gap-1">
            <ThemeSwitcher compact />
            <Tooltip content="账户" side="bottom">
              <ButtonLink variant="ghost" size="icon" href={webHref('/account')} aria-label="账户">
                <UserRound className="size-3.5" aria-hidden />
              </ButtonLink>
            </Tooltip>
          </div>
        </header>
        <main id="admin-main" tabIndex={-1} className="min-h-0 flex-1 overflow-auto">
          <div
            className={
              business
                ? 'admin-page-frame admin-page-frame-scrollable'
                : 'mx-auto flex w-full max-w-7xl min-w-0 flex-col px-4 py-5 sm:px-6 lg:px-8'
            }
          >
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
