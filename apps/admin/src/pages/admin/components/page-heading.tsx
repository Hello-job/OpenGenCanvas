import { ThemeSwitcher } from '@opengencanvas/ui/components/theme-switcher'
import { MobileNavigation } from '@/layouts/admin-navigation'
import { NavigationSearch } from '@/layouts/navigation-search'
import type { ReactNode } from 'react'

export function AdminHeading({
  title,
  summary,
  children,
}: {
  title: string
  summary?: ReactNode
  children?: ReactNode
}) {
  return (
    <header className="admin-page-header mb-3 flex shrink-0 flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-2">
        <MobileNavigation />
        <div className="min-w-0">
          <h1 className="admin-page-title wrap-anywhere">{title}</h1>
          {summary && <p className="mt-1 text-xs text-muted-foreground">{summary}</p>}
        </div>
      </div>
      <div className="ms-auto flex items-center gap-1.5">
        <NavigationSearch />
        <ThemeSwitcher compact />
      </div>
      {children && <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div>}
    </header>
  )
}
