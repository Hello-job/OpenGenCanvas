import type { ReactNode } from 'react'
import { TableScrollRegion } from '@opengencanvas/ui/components/ui/table-scroll-region'
import { cn } from '@opengencanvas/ui/lib/utils'

// Only the standalone admin uses the dashboard surface; account panels retain their layout.
export function CreditTableSurface({
  admin,
  label,
  className,
  children,
}: {
  admin: boolean
  label: string
  className?: string
  children: ReactNode
}) {
  return admin ? (
    <TableScrollRegion
      label={label}
      className={cn(
        '[&_table]:border-separate [&_table]:border-spacing-0 [&_tbody_tr:hover]:bg-accent [&_tbody_tr:last-child>*]:border-b-0 [&_th]:h-10 [&_th]:font-medium [&_th]:text-soft [&_thead]:bg-field [&_tr>*]:border-b [&_tr>*]:border-line [&_tr>*]:px-3 [&_tr>*]:py-1.5',
        className,
      )}
    >
      {children}
    </TableScrollRegion>
  ) : (
    <div className={cn('overflow-x-auto', className)}>{children}</div>
  )
}
