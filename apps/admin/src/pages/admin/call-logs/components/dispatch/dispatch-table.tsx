import { ArrowUpRight } from 'lucide-react'
import { StatusBadge } from '@/pages/admin/components/status-badge'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { Table, TableBody, TableCell, TableHead, TableHeader } from '@/components/ui/table'
import type { CallLog } from '../../services/call-logs'
import {
  callLogMessages as messages,
  callLogStatuses as statuses,
  callLogViews,
} from '@/i18n/messages/call-logs'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { AdminTablePanel } from '@/pages/admin/components/list-layout'
import { Pagination } from '@/pages/admin/components/pagination'
import { date, duration } from '../../utils/format'

export function DispatchTable({
  rows,
  total,
  page,
  busy,
  loading,
  onPage,
  onDispatch,
}: {
  rows: CallLog[]
  total: number
  page: number
  busy: boolean
  loading: boolean
  onPage: (value: number) => void
  onDispatch: (row: CallLog) => void
}) {
  return (
    <AdminTablePanel
      label={callLogViews.dispatch}
      empty={rows.length === 0}
      loading={loading}
      footer={<Pagination page={page} total={total} disabled={busy} onChange={onPage} />}
    >
      <Table className="admin-stacked-table admin-log-table">
        <TableHeader className="max-md:sr-only">
          <tr>
            <TableHead>{messages.model}</TableHead>
            <TableHead>{messages.time}</TableHead>

            <TableHead>{messages.status}</TableHead>
            <TableHead>{messages.upstreamId}</TableHead>
            <TableHead>{messages.latency}</TableHead>
            <TableHead>{messages.details}</TableHead>
          </tr>
        </TableHeader>
        <TableBody>
          {rows.map((call) => (
            <tr key={`${call.businessId}:${call.attempt}`}>
              <TableCell>
                <button
                  type="button"
                  className="hover:text-admin-emphasis flex max-w-52 items-center gap-2 font-medium text-foreground"
                  onClick={() => onDispatch(call)}
                >
                  <ModelIcon model={{ name: call.modelName || call.modelId }} className="size-5" />
                  <span
                    className="min-w-0 truncate text-start"
                    title={call.modelName || call.modelId}
                  >
                    {call.modelName || call.modelId}
                    <span
                      className="block truncate text-xs text-muted-foreground"
                      title={call.connectionName || call.connectionId}
                    >
                      {call.connectionName || call.connectionId}
                    </span>
                  </span>
                </button>
              </TableCell>
              <TableCell>{date(call.createdAt)}</TableCell>
              <TableCell>
                <StatusBadge
                  tone={
                    call.status === 'succeeded'
                      ? 'success'
                      : call.status === 'failed' || call.status === 'rejected'
                        ? 'error'
                        : call.status === 'uncertain'
                          ? 'warning'
                          : call.status === 'skipped'
                            ? 'neutral'
                            : 'info'
                  }
                >
                  {statuses[call.status]}
                </StatusBadge>
              </TableCell>
              <TableCell>
                <span className="block truncate md:max-w-44" title={call.upstreamRequestId}>
                  <span className="mr-2 md:hidden">{messages.upstreamId}</span>
                  {call.upstreamRequestId || '—'}
                </span>
              </TableCell>
              <TableCell>{duration(call.durationMs)}</TableCell>
              <TableCell>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={messages.show}
                  onClick={() => onDispatch(call)}
                >
                  <ArrowUpRight className="size-4" aria-hidden />
                </Button>
              </TableCell>
            </tr>
          ))}
        </TableBody>
      </Table>
    </AdminTablePanel>
  )
}
