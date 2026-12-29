import { cn } from '@opengencanvas/ui/lib/utils'
import type { ComponentProps } from 'react'

// These tiles use HTML drag-and-drop. Motion's onDrag handlers receive a pan gesture.
export function Button({
  variant,
  size,
  className,
  ...props
}: ComponentProps<'button'> & { variant?: 'ghost' | 'outline'; size?: 'icon' | 'sm' }) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex cursor-pointer items-center justify-center gap-2 rounded-control text-sm transition-colors focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none',
        size === 'icon' ? 'size-8' : 'h-8 px-3',
        variant
          ? 'text-muted-foreground hover:bg-accent hover:text-foreground'
          : 'bg-primary text-primary-foreground hover:bg-primary-hover',
        variant === 'outline' && 'border border-border',
        className,
      )}
      {...props}
    />
  )
}
