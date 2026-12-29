import { useEffect, useRef, useState } from 'react'
import { getRouteApi, Outlet, useRouterState } from '@tanstack/react-router'
import { ChevronRight, PanelLeft, X } from 'lucide-react'
import { webHref } from '@opengencanvas/client/lib/auth/login-redirect'
import { ThemeSwitcher } from '@opengencanvas/ui/components/theme-switcher'
import { Button, ButtonLink } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { adminNavigationMessages as messages } from '@/i18n/messages/navigation'
import { AdminNavigation, AdminSidebarBrand, AdminSidebarFooter } from './admin-navigation'
import { destinations } from './navigation'
import { NavigationSearch } from './navigation-search'
import { useScrollbarVisibility } from './use-scrollbar-visibility'

export function AdminShell() {
  useScrollbarVisibility()
  const { user } = getRouteApi('/_admin').useRouteContext()
  const current = useRouterState({
    select: (state) =>
      destinations.find((item) => state.location.pathname.replace(/\/$/, '').endsWith(item.to)),
  })
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [compact, setCompact] = useState(false)
  const rail = collapsed || compact
  const desktopTrigger = useRef<HTMLButtonElement>(null)
  const toggleLabel = collapsed ? messages.expand : messages.collapse

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 695px)')
    const update = () => {
      setCompact(!desktop.matches)
      if (desktop.matches) setMobileOpen(false)
    }
    update()
    desktop.addEventListener('change', update)
    return () => desktop.removeEventListener('change', update)
  }, [])

  return (
    <div data-admin-root className="flex h-dvh min-w-0 overflow-hidden bg-shell text-foreground">
      <a
        href="#admin-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-popover focus:px-4 focus:py-2 focus:shadow-dropdown"
      >
        {messages.skip}
      </a>
      <aside
        id="admin-desktop-navigation"
        data-collapsed={rail}
        className="admin-sidebar min-h-0 shrink-0 flex-col"
      >
        <AdminSidebarBrand collapsed={rail} />
        <AdminNavigation collapsed={rail} />
        <AdminSidebarFooter collapsed={rail} />
      </aside>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col pe-(--admin-inset) pb-(--admin-inset) max-[481px]:ps-(--admin-inset)">
        <header className="flex h-(--admin-header) shrink-0 items-center gap-1.5 text-muted-foreground">
          <Tooltip content={toggleLabel} side="bottom">
            <Button
              ref={desktopTrigger}
              variant="ghost"
              size="icon"
              className="hidden shrink-0 min-[695px]:inline-flex"
              aria-label={toggleLabel}
              aria-expanded={!collapsed}
              aria-controls="admin-desktop-navigation"
              onClick={() => setCollapsed((value) => !value)}
            >
              <PanelLeft className="size-4" aria-hidden />
            </Button>
          </Tooltip>
          <Dialog.Root open={mobileOpen} onOpenChange={setMobileOpen}>
            <Dialog.Trigger asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label={messages.open}
                className="shrink-0 min-[695px]:hidden"
              >
                <PanelLeft className="size-4" aria-hidden />
              </Button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="bg-admin-shade fixed inset-0 z-[100]" />
              <Dialog.Content
                className="fixed inset-y-0 start-0 z-[101] flex w-[min(17rem,85vw)] flex-col rounded-e-content border-e border-border bg-shell text-foreground shadow-panel"
                aria-describedby={undefined}
                onCloseAutoFocus={(event) => {
                  const trigger = desktopTrigger.current
                  if (trigger?.offsetWidth) {
                    event.preventDefault()
                    trigger.focus()
                  }
                }}
              >
                <div className="flex shrink-0 items-center justify-between pe-3">
                  <Dialog.Title className="sr-only">{messages.navigation}</Dialog.Title>
                  <AdminSidebarBrand collapsed={false} close={() => setMobileOpen(false)} />
                  <Dialog.Close asChild>
                    <Button variant="ghost" size="icon" aria-label={messages.close}>
                      <X className="size-4" aria-hidden />
                    </Button>
                  </Dialog.Close>
                </div>
                <AdminNavigation close={() => setMobileOpen(false)} />
                <AdminSidebarFooter />
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          {current && (
            <>
              <span className="hidden shrink-0 sm:inline">{current.group}</span>
              <ChevronRight aria-hidden className="hidden size-3.5 shrink-0 sm:block" />
              <span className="truncate font-medium text-soft">{current.label}</span>
            </>
          )}
          <div className="ms-auto flex shrink-0 items-center gap-1.5">
            <NavigationSearch />
            <div className="rounded-control border border-border bg-popover shadow-control">
              <ThemeSwitcher compact />
            </div>
            <Tooltip content={messages.account} side="bottom">
              <ButtonLink
                variant="ghost"
                size="icon"
                href={webHref('/account')}
                aria-label={messages.account}
                className="bg-admin-violet/15 text-admin-emphasis hover:bg-admin-violet/25 font-semibold"
              >
                {user.email.slice(0, 1).toUpperCase()}
              </ButtonLink>
            </Tooltip>
          </div>
        </header>
        <main
          id="admin-main"
          tabIndex={-1}
          className="min-h-0 min-w-0 flex-1 overflow-auto rounded-content border border-border bg-panel outline-none"
        >
          <div className="admin-page-frame flex min-h-full min-w-0 flex-col px-(--admin-gutter) pb-4">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
