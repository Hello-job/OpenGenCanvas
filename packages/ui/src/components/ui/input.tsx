import type { ComponentProps } from 'react'
import { cn } from '@opengencanvas/ui/lib/utils'

const fieldClassName =
  'h-10 min-w-0 rounded-[var(--radius-control)] border border-input bg-field px-3 text-sm text-foreground transition-colors duration-150 placeholder:text-placeholder hover:border-border-strong focus-visible:border-border-strong focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none'

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(fieldClassName, className)} {...props} />
}

export function Select({ className, ...props }: ComponentProps<'select'>) {
  return <select className={cn(fieldClassName, className)} {...props} />
}
