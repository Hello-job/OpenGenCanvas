import {
  callLogMessages as messages,
  upstreamRequestLabels as kinds,
} from '@/i18n/messages/call-logs'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormSelect } from '@/components/ui/form-select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRowHeader,
} from '@/components/ui/table'
import { AdminTablePanel } from '@/pages/admin/components/list-layout'
import { AdminError } from '@/pages/admin/components/request-error'
import { listCallRequests, type CallLog, type UpstreamRequestKind } from '../../services/call-logs'

export function UpstreamRequestLog({ row }: { row: CallLog }) {
  const [kind, setKind] = useState<UpstreamRequestKind | ''>('')
  const [pages, setPages] = useState<string[]>([])
  const before = pages.at(-1)
  const query = useQuery({
    queryKey: ['admin-upstream-requests', row.businessId, row.attempt, kind, before],
    queryFn: ({ signal }) => listCallRequests(row, kind, before, signal),
    retry: false,
  })
  const data = query.data
  const next = data?.hasMore ? data.rows.at(-1)?.id : undefined

  return (
    <section className="grid min-w-0 gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3>{messages.upstreamHttpRequests}</h3>
        <FormSelect
          aria-label={messages.upstreamRequestKind}
          name="upstream-request-kind"
          value={kind}
          onValueChange={(value) => {
            setKind(value as UpstreamRequestKind | '')
            setPages([])
          }}
        >
          <option value="">{messages.allRequestKinds}</option>
          {Object.entries(kinds).map(([value, label]) => (
            <option value={value} key={value}>
              {label}
            </option>
          ))}
        </FormSelect>
      </div>
      <AdminError error={query.error?.message ?? ''} retry={() => void query.refetch()} />
      <AdminTablePanel
        label={messages.upstreamHttpRequests}
        loading={query.isPending}
        empty={data?.rows.length === 0}
        footer={
          (pages.length > 0 || next) && (
            <div className="flex justify-end gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={pages.length === 0 || query.isPending}
                onClick={() => setPages((current) => current.slice(0, -1))}
              >
                {messages.previousPage}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={!next}
                onClick={() => next && setPages((current) => [...current, next])}
              >
                {messages.nextPage}
              </Button>
            </div>
          )
        }
      >
        <Table>
          <TableHeader>
            <tr>
              <TableHead>{messages.operation}</TableHead>
              <TableHead>{messages.request}</TableHead>
              <TableHead>{messages.response}</TableHead>
              <TableHead>{messages.elapsed}</TableHead>
              <TableHead className="max-sm:sr-only">{messages.from}</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {data?.rows.map((request) => (
              <tr key={request.id}>
                <TableRowHeader>
                  {kinds[request.kind]}
                  <span className="block text-xs text-muted-foreground sm:hidden">
                    {new Date(request.startedAt).toLocaleString('zh-CN')}
                  </span>
                </TableRowHeader>
                <TableCell>{request.method}</TableCell>
                <TableCell>
                  {request.statusCode ?? '—'}
                  {request.failure === 'transport' && messages.transportInterrupted}
                  {request.failure === 'body' && messages.bodyInterrupted}
                </TableCell>
                <TableCell>{request.durationMs} ms</TableCell>
                <TableCell className="max-sm:hidden">
                  {new Date(request.startedAt).toLocaleString('zh-CN')}
                </TableCell>
              </tr>
            ))}
          </TableBody>
        </Table>
      </AdminTablePanel>
    </section>
  )
}
