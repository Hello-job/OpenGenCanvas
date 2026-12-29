import type { ComponentProps } from 'react'
import { Loader2Icon } from 'lucide-react'
import { cn } from '@opengencanvas/ui/lib/utils'

// Adapted from shadcn/ui Spinner (MIT).
export function Spinner({ className, ...props }: ComponentProps<'svg'>) {
  return (
    <Loader2Icon
      role="status"
      aria-label="加载中"
      className={cn('size-3.5 motion-safe:animate-spin', className)}
      {...props}
    />
  )
}
