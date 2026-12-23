'use client'
// Adapted from beui.dev/r/input.json (MIT). Native events preserve form validation.

import { forwardRef, type ComponentProps, type ReactNode } from 'react'
import { cn } from '@openmera/ui/lib/utils'

const fieldClassName =
  'w-full min-w-0 rounded-[var(--radius-control)] border border-input bg-field text-sm text-foreground transition-colors duration-150 focus-within:border-border-strong motion-reduce:transition-none has-[:disabled]:opacity-50'
const inputClassName =
  'h-10 w-full min-w-0 bg-transparent px-3 text-sm leading-5 outline-none placeholder:text-placeholder disabled:cursor-not-allowed read-only:text-soft'

export const Input = forwardRef<
  HTMLInputElement,
  ComponentProps<'input'> & { leftIcon?: ReactNode; rightIcon?: ReactNode }
>(function Input({ className, leftIcon, rightIcon, ...props }, ref) {
  return (
    <span className={cn('relative inline-flex items-center', fieldClassName)}>
      {leftIcon && (
        <span
          className="pointer-events-none absolute left-3 text-soft [&_svg]:size-3.5"
          aria-hidden
        >
          {leftIcon}
        </span>
      )}
      <input
        {...props}
        ref={ref}
        className={cn(inputClassName, leftIcon && 'pl-9', rightIcon && 'pr-10', className)}
      />
      {rightIcon && <span className="absolute right-1 text-soft">{rightIcon}</span>}
    </span>
  )
})

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return (
    <textarea
      {...props}
      className={cn(
        fieldClassName,
        'min-h-24 resize-y px-3 py-2 leading-6 outline-none placeholder:text-placeholder focus:border-border-strong disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
    />
  )
}
