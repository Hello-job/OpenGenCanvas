import type { ReactNode } from 'react'
import { cn } from '@opengencanvas/ui/lib/utils'

export function TableScrollRegion({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Arrow keys scroll the named region when it has focus.
    <div
      role="region"
      aria-label={label}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users must be able to scroll the data region.
      tabIndex={0}
      onKeyDown={(event) => {
        const region = event.currentTarget
        if (
          event.target !== region ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') ||
          region.scrollWidth <= region.clientWidth
        )
          return
        event.preventDefault()
        region.scrollBy({ left: event.key === 'ArrowRight' ? 48 : -48 })
      }}
      className={cn(
        'min-w-0 overflow-x-auto rounded-[var(--radius-control)] border border-border bg-panel outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring',
        className,
      )}
    >
      {children}
    </div>
  )
}
