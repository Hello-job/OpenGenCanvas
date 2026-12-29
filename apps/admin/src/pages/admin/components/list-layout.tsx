import { adminMessages as messages } from '@/i18n/messages/admin'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import type { ComponentProps, ReactNode } from 'react'
import { Inbox, RefreshCw, Search, type LucideIcon } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { TableScrollRegion } from '@opengencanvas/ui/components/ui/table-scroll-region'
import { cn } from '@opengencanvas/ui/lib/utils'
import { Input } from '@/components/ui/beui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRowHeader,
} from '@/components/ui/table'

export function AdminToolbar({ className, ...props }: ComponentProps<'search'>) {
  return (
    <search
      className={cn('admin-toolbar mb-3 flex shrink-0 flex-wrap items-center gap-2', className)}
      {...props}
    />
  )
}

export function AdminSettingsTable({
  label,
  rows,
  loading,
}: {
  label: string
  rows: { label: string; value: ReactNode }[]
  loading?: boolean
}) {
  return (
    <AdminTablePanel label={label} loading={loading}>
      <Table className="table-fixed whitespace-normal">
        <TableHeader>
          <tr>
            <TableHead className="w-32 sm:w-48">{messages.setting}</TableHead>
            <TableHead>{messages.currentValue}</TableHead>
          </tr>
        </TableHeader>
        <TableBody>
          {rows.map(({ label, value }) => (
            <tr key={label}>
              <TableRowHeader className="py-3">{label}</TableRowHeader>
              <TableCell className="py-3 wrap-anywhere">{value}</TableCell>
            </tr>
          ))}
        </TableBody>
      </Table>
    </AdminTablePanel>
  )
}

export function AdminSearch(props: ComponentProps<'input'>) {
  return (
    <div className="min-w-0 max-sm:flex-[1_1_8rem] sm:w-52">
      <Input
        {...props}
        leftIcon={<Search />}
        className="h-[calc(var(--admin-control)-2px)] pr-3 pl-9 text-xs"
      />
    </div>
  )
}

export function AdminRefresh({
  label = messages.refresh,
  ...props
}: Omit<ComponentProps<typeof IconButton>, 'children'> & { label?: string }) {
  return (
    <IconButton {...props} aria-label={label} title={label}>
      <RefreshCw aria-hidden />
    </IconButton>
  )
}

export function AdminTablePanel({
  label,
  children,
  footer,
  empty = false,
  loading = false,
  icon: Icon = Inbox,
}: {
  label: string
  children: ReactNode
  footer?: ReactNode
  empty?: boolean
  loading?: boolean
  icon?: LucideIcon
}) {
  return (
    <div className="admin-table-panel flex min-w-0 shrink-0 flex-col">
      <TableScrollRegion label={label}>
        {children}
        {(empty || loading) && (
          <div className="grid min-h-32 place-items-center text-muted-foreground">
            {loading ? (
              <Spinner aria-label={messages.loadingRecords} />
            ) : (
              <span className="flex flex-col items-center gap-2 text-xs">
                <Icon className="size-5" aria-hidden />
                {messages.noRecords}
              </span>
            )}
          </div>
        )}
      </TableScrollRegion>
      {footer}
    </div>
  )
}
