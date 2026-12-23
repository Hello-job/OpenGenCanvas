import type { ReactNode } from 'react'

export function AdminHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="admin-page-header mb-4 flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <h1 className="admin-page-title min-w-0 text-sm font-semibold break-words">{title}</h1>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  )
}
