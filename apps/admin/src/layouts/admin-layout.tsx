import { useEffect, useState } from 'react'
import { Outlet } from '@tanstack/react-router'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { adminNavigationMessages as messages } from '@/i18n/messages/navigation'
import { AdminNavigation, AdminSidebarBrand } from './admin-navigation'
import { useScrollbarVisibility } from './use-scrollbar-visibility'

export function AdminShell() {
  useScrollbarVisibility()
  const [collapsed, setCollapsed] = useState(false)
  const [compact, setCompact] = useState(false)
  const rail = collapsed || compact
  const toggleLabel = collapsed ? messages.expand : messages.collapse
  const Toggle = collapsed ? PanelLeftOpen : PanelLeftClose

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 695px)')
    const update = () => setCompact(!desktop.matches)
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
        className="admin-sidebar admin-navigation-surface min-h-0 shrink-0 flex-col overflow-hidden rounded-content"
      >
        <AdminSidebarBrand collapsed={rail} />
        <AdminNavigation collapsed={rail} />
        <Tooltip content={toggleLabel} side="right">
          <Button
            variant="ghost"
            size="icon"
            className="mx-3 mb-4 hidden size-9 shrink-0 self-start bg-white/5 text-soft min-[695px]:inline-flex"
            aria-label={toggleLabel}
            aria-expanded={!collapsed}
            aria-controls="admin-desktop-navigation"
            onClick={() => setCollapsed((value) => !value)}
          >
            <Toggle className="size-4" aria-hidden />
          </Button>
        </Tooltip>
      </aside>
      <main
        id="admin-main"
        tabIndex={-1}
        className="min-h-0 min-w-0 flex-1 overflow-auto outline-none"
      >
        <div className="admin-page-frame flex min-h-full min-w-0 flex-col px-(--admin-gutter) pb-4">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
