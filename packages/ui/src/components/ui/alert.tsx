import type { ComponentProps } from 'react'
import { cn } from '@opengencanvas/ui/lib/utils'

// Compact shadcn/ui Alert for persistent feedback inside a panel, node or task.
export function Alert({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert"
      role="alert"
      className={cn('text-sm wrap-anywhere text-warning', className)}
      {...props}
    />
  )
}
