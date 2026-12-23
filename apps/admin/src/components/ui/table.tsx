import type { ComponentProps } from 'react'
import { cn } from '@openmera/ui/lib/utils'

const cell = 'border-b border-line px-3 py-1.5 align-middle'

export function Table({ className, ...props }: ComponentProps<'table'>) {
  return (
    <table
      className={cn(
        'w-full border-separate border-spacing-0 text-start text-sm whitespace-nowrap',
        className,
      )}
      {...props}
    />
  )
}

export function TableHeader({ className, ...props }: ComponentProps<'thead'>) {
  return (
    <thead
      className={cn(
        'bg-field text-soft [&>tr>th:first-child]:sticky [&>tr>th:first-child]:start-0 [&>tr>th:first-child]:z-10 [&>tr>th:first-child]:bg-field',
        className,
      )}
      {...props}
    />
  )
}

export function TableBody({ className, ...props }: ComponentProps<'tbody'>) {
  return (
    <tbody
      className={cn(
        '[&>tr:hover]:bg-accent [&>tr:hover>th]:bg-field [&>tr:last-child>*]:border-b-0',
        className,
      )}
      {...props}
    />
  )
}

export function TableHead({ className, ...props }: ComponentProps<'th'>) {
  return (
    <th scope="col" className={cn(cell, 'h-10 text-start font-medium', className)} {...props} />
  )
}

export function TableCell({ className, ...props }: ComponentProps<'td'>) {
  return (
    <td
      className={cn(
        cell,
        '[&_small]:mt-1 [&_small]:block [&_small]:max-w-[280px] [&_small]:truncate [&_small]:text-sm [&_small]:text-muted-foreground [&_strong]:block [&_strong]:font-medium',
        className,
      )}
      {...props}
    />
  )
}

export function TableRowHeader({ className, ...props }: ComponentProps<'th'>) {
  return (
    <th
      scope="row"
      className={cn(cell, 'sticky start-0 z-10 bg-panel text-start font-medium', className)}
      {...props}
    />
  )
}
