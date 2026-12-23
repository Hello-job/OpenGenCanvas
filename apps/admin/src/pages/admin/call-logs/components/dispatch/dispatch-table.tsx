import { Table, TableBody, TableCell, TableHead, TableHeader } from '@/components/ui/table'
import type { CallLog } from '../../services/call-logs'
import {
  callLogMessages as messages,
  callLogStatuses as statuses,
  callLogViews,
} from '@/i18n/messages/call-logs'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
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
      <Table>
        <TableHeader>
          <tr>
            <TableHead>{messages.time}</TableHead>
            <TableHead>{messages.model}</TableHead>
            <TableHead>{messages.channel}</TableHead>
            <TableHead>{messages.status}</TableHead>
            <TableHead>{messages.upstreamId}</TableHead>
            <TableHead>{messages.latency}</TableHead>
            <TableHead>{messages.details}</TableHead>
          </tr>
        </TableHeader>
        <TableBody>
          {rows.map((call) => (
            <tr key={`${call.businessId}:${call.attempt}`}>
              <TableCell>{date(call.createdAt)}</TableCell>
              <TableCell>{call.modelName || call.modelId}</TableCell>
              <TableCell>{call.connectionName || call.connectionId}</TableCell>
              <TableCell>{statuses[call.status]}</TableCell>
              <TableCell>{call.upstreamRequestId || '—'}</TableCell>
              <TableCell>{duration(call.durationMs)}</TableCell>
              <TableCell>
                <Button variant="ghost" size="sm" onClick={() => onDispatch(call)}>
                  {messages.show}
                </Button>
              </TableCell>
            </tr>
          ))}
        </TableBody>
      </Table>
    </AdminTablePanel>
  )
}
