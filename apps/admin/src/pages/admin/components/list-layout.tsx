import { adminMessages as messages } from '@/i18n/messages/admin'
import { Spinner } from '@openmera/ui/components/ui/spinner'
import type { ComponentProps, ReactNode } from 'react'
import { Inbox, RefreshCw, Search, type LucideIcon } from 'lucide-react'
import { IconButton } from '@openmera/ui/components/ui/button'
import { TableScrollRegion } from '@openmera/ui/components/ui/table-scroll-region'
import { cn } from '@openmera/ui/lib/utils'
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
      className={cn('mb-3 flex shrink-0 flex-wrap items-center gap-2', className)}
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
    <div className="w-full min-w-0 sm:w-64">
      <Input {...props} leftIcon={<Search />} className="h-[34px] py-2 pr-3 pl-9 text-sm" />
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
    <div className="flex min-w-0 shrink-0 flex-col gap-2">
      <TableScrollRegion label={label}>
        {children}
        {(empty || loading) && (
          <div className="grid min-h-32 place-items-center text-muted-foreground">
            {loading ? (
              <Spinner aria-label={messages.loadingRecords} />
            ) : (
              <Icon className="size-3.5" aria-label={messages.noRecords} />
            )}
          </div>
        )}
      </TableScrollRegion>
      {footer}
    </div>
  )
}
