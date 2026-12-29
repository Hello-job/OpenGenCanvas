import type { ReactNode } from 'react'

export function PriceTierSection({
  title,
  scope,
  last,
  action,
  children,
}: {
  title: string
  scope: string
  last: boolean
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="relative min-w-0">
      <details
        className="admin-price-tier rounded-menu border border-line"
        open={last}
        onInvalidCapture={(event) => {
          event.currentTarget.open = true
        }}
      >
        <summary className="w-full bg-field ps-3 pe-20 text-sm hover:bg-accent">
          <span className="shrink-0">{title}</span>
          <span className="truncate text-xs text-muted-foreground" title={scope}>
            {scope}
          </span>
        </summary>
        <div className="grid min-w-0 gap-3 p-3">{children}</div>
      </details>
      {action && <div className="absolute end-2 top-0 flex h-12 items-center">{action}</div>}
    </section>
  )
}
