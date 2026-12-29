import type { ComponentProps } from 'react'
import { cn } from '@opengencanvas/ui/lib/utils'

// The children-based variant of shadcn/ui FieldError (MIT).
export function FieldError({ children, className, ...props }: ComponentProps<'div'>) {
  if (!children) return null
  return (
    <div
      role="alert"
      data-slot="field-error"
      className={cn('text-sm wrap-anywhere text-destructive', className)}
      {...props}
    >
      {children}
    </div>
  )
}
