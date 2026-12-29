// Adapted from https://beui.dev/r/tilt-card.json (MIT; docs/licenses/beui-MIT.txt).
// Connection feedback uses a stable outline so targets remain aligned with canvas handles.
import type { ReactNode } from 'react'
import { cn } from '@opengencanvas/ui/lib/utils'

export function TiltCard({
  children,
  point,
  className,
}: {
  children: ReactNode
  point: { x: number; y: number } | null
  className?: string
}) {
  return (
    <div
      data-connection-highlight={point ? 'true' : undefined}
      className={cn(
        'relative rounded-[var(--radius-content)] border bg-surface transition-colors duration-150 motion-reduce:transition-none',
        point && 'border-selection',
        className,
      )}
    >
      {children}
    </div>
  )
}
