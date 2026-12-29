import { callLogMessages as messages, upstreamRequestLabels } from '@/i18n/messages/call-logs'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRowHeader,
} from '@/components/ui/table'
import { AdminTablePanel } from '@/pages/admin/components/list-layout'
import { Pagination } from '@/pages/admin/components/pagination'
import type { CallLog, UpstreamReportRow } from '../../services/call-logs'

export function UpstreamRequestReport({
  rows,
  total,
  page,
  busy,
  loading,
  onPage,
  onDispatch,
}: {
  rows: UpstreamReportRow[]
  total: number
  page: number
  busy: boolean
  loading: boolean
  onPage: (page: number) => void
  onDispatch: (row: CallLog) => void
}) {
  return (
    <AdminTablePanel
      label={messages.upstreamRequestsAcrossOrders}
      empty={rows.length === 0}
      loading={loading}
      footer={<Pagination page={page} total={total} disabled={busy} onChange={onPage} />}
    >
      <Table>
        <TableHeader>
          <tr>
            <TableHead>{messages.operation}</TableHead>
            <TableHead>{messages.time}</TableHead>

            <TableHead>{messages.model}</TableHead>
            <TableHead>{messages.response}</TableHead>
            <TableHead>{messages.elapsed}</TableHead>
            <TableHead>{messages.order}</TableHead>
            <TableHead>{messages.details}</TableHead>
          </tr>
        </TableHeader>
        <TableBody>
          {rows.map(
            ({ id, kind, method, startedAt, statusCode, failure, durationMs, dispatch }) => (
              <tr key={id}>
                <TableRowHeader>{upstreamRequestLabels[kind]}</TableRowHeader>
                <TableCell>{new Date(startedAt).toLocaleString('zh-CN')}</TableCell>
                <TableCell>
                  <span
                    className="block max-w-48 truncate"
                    title={dispatch.modelName || dispatch.modelId}
                  >
                    {dispatch.modelName || dispatch.modelId}
                  </span>
                  <small>{dispatch.connectionName || dispatch.connectionId}</small>
                </TableCell>
                <TableCell>
                  {method} {statusCode ?? '—'}
                  {failure === 'transport' && messages.transportInterrupted}
                  {failure === 'body' && messages.bodyInterrupted}
                </TableCell>
                <TableCell>{durationMs} ms</TableCell>
                <TableCell>{dispatch.orderId || '—'}</TableCell>
                <TableCell>
                  <Button variant="ghost" size="sm" onClick={() => onDispatch(dispatch)}>
                    {messages.show}
                  </Button>
                </TableCell>
              </tr>
            ),
          )}
        </TableBody>
      </Table>
    </AdminTablePanel>
  )
}
