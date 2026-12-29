import { adminNavigationMessages as messages } from '@/i18n/messages/navigation'
import { Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { webHref } from '@opengencanvas/client/lib/auth/login-redirect'
import { BrandLogo } from '@opengencanvas/ui/components/brand-logo'
import { ButtonLink } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { cn } from '@opengencanvas/ui/lib/utils'
import { navigation } from './navigation'
import { NavigationIcon } from './navigation-icons'

export function AdminSidebarBrand({
  collapsed,
  close,
}: {
  collapsed: boolean
  close?: () => void
}) {
  return (
    <Link
      to="/providers"
      search={{}}
      onClick={close}
      aria-label={messages.brand}
      className={cn(
        'flex h-(--admin-header) shrink-0 items-center',
        collapsed ? 'justify-center' : 'px-4',
      )}
    >
      <BrandLogo compact={collapsed} className={collapsed ? 'w-6' : 'max-w-full'} />
    </Link>
  )
}

export function AdminNavigation({
  collapsed = false,
  close,
}: {
  collapsed?: boolean
  close?: () => void
}) {
  return (
    <nav
      aria-label={messages.navigation}
      className={cn(
        'min-h-0 flex-1 overflow-y-auto overscroll-contain pb-3',
        collapsed ? 'px-2' : 'px-3',
      )}
    >
      {navigation.map(({ title, items }) => (
        <section
          key={title}
          className="not-first:mt-3 not-first:border-t not-first:border-border not-first:pt-2.5"
        >
          <h2
            className={cn(
              'px-2.5 py-1.5 text-xs font-medium text-muted-foreground',
              collapsed && 'sr-only',
            )}
          >
            {title}
          </h2>
          <ul className="flex min-w-0 flex-col gap-0.5">
            {items.map(({ label, icon, to }) => (
              <li key={to}>
                <Tooltip content={collapsed ? label : undefined} side="right">
                  <Link
                    to={to}
                    onClick={close}
                    activeOptions={{ exact: true, includeSearch: false }}
                    activeProps={{ 'aria-current': 'page' }}
                    className={cn('admin-nav-link', collapsed && 'is-collapsed')}
                  >
                    <NavigationIcon name={icon} />
                    <span className={collapsed ? 'sr-only' : 'truncate'}>{label}</span>
                  </Link>
                </Tooltip>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  )
}

export function AdminSidebarFooter({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <footer className="shrink-0 border-t border-admin-line p-2">
      <Tooltip content={collapsed ? messages.backToWorkbench : undefined} side="right">
        <ButtonLink
          href={webHref('/workbench')}
          variant="ghost"
          size="sm"
          className={cn(
            'h-9 w-full justify-start gap-2.5 px-2 text-soft',
            collapsed && 'justify-center px-0',
          )}
        >
          <ArrowLeft className="size-3.5 shrink-0" aria-hidden />
          <span className={collapsed ? 'sr-only' : undefined}>{messages.backToWorkbench}</span>
        </ButtonLink>
      </Tooltip>
    </footer>
  )
}
