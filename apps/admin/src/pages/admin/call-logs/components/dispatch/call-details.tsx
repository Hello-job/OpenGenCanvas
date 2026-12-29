import { callLogMessages as messages, callLogStatuses as statuses } from '@/i18n/messages/call-logs'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Table, TableBody, TableCell, TableHead, TableHeader } from '@/components/ui/table'
import { AdminError } from '@/pages/admin/components/request-error'
import { EditorBody, EditorDialog } from '@/pages/admin/components/editor-dialog'
import { MediaTaskActions } from '@/pages/admin/media-tasks/components/media-task-actions'
import { AdminTablePanel } from '@/pages/admin/components/list-layout'
import { UpstreamRequestLog } from '../upstream/upstream-request-log'
import { callLogAssetURL, getCallLogDetail, type CallLog } from '../../services/call-logs'
import { duration } from '../../utils/format'

export function CallDetails({
  row,
  close,
  audit,
}: {
  row: CallLog
  close: () => void
  audit: (id: string) => void
}) {
  const detail = useQuery({
    queryKey: ['admin-call-log', row.businessId, row.attempt],
    queryFn: ({ signal }) => getCallLogDetail(row, signal),
    retry: false,
  })
  const value = detail.data
  return (
    <EditorDialog title={messages.callDetails} dirty={false} busy={false} close={close}>
      <EditorBody>
        <AdminError error={detail.error?.message ?? ''} retry={() => void detail.refetch()} />
        {detail.isPending && <span role="status">{messages.loading}</span>}
        {value && (
          <>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2">
              <dt>{messages.businessId}</dt>
              <dd className="break-all">{value.businessId}</dd>
              {value.orderId && (
                <>
                  <dt>{messages.creditOrder}</dt>
                  <dd className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="ghost" onClick={() => audit(value.orderId!)}>
                      {value.orderId}
                    </Button>
                    {value.walletState}
                  </dd>
                </>
              )}
              {value.actorId && (
                <>
                  <dt>{messages.actor}</dt>
                  <dd>{value.actorId}</dd>
                </>
              )}
            </dl>
            <AdminTablePanel label={messages.dispatchHistory}>
              <Table>
                <TableHeader>
                  <tr>
                    <TableHead>{messages.attempt}</TableHead>
                    <TableHead>{messages.channel}</TableHead>
                    <TableHead>{messages.status}</TableHead>
                    <TableHead>{messages.upstreamId}</TableHead>
                    <TableHead>{messages.duration}</TableHead>
                    <TableHead>{messages.queue}</TableHead>
                    <TableHead>{messages.provider}</TableHead>
                    <TableHead>{messages.archive}</TableHead>
                  </tr>
                </TableHeader>
                <TableBody>
                  {[...value.attempts]
                    .sort((a, b) => a.attempt - b.attempt)
                    .map((attempt) => (
                      <tr key={attempt.attempt}>
                        <TableCell>{attempt.attempt}</TableCell>
                        <TableCell>{attempt.connectionName ?? attempt.connectionId}</TableCell>
                        <TableCell>
                          {statuses[attempt.status]} {attempt.reason}
                        </TableCell>
                        <TableCell>{attempt.upstreamRequestId || '—'}</TableCell>
                        <TableCell>{duration(attempt.durationMs)}</TableCell>
                        <TableCell>{duration(attempt.queueMs)}</TableCell>
                        <TableCell>{duration(attempt.providerMs)}</TableCell>
                        <TableCell>{duration(attempt.archiveMs)}</TableCell>
                      </tr>
                    ))}
                </TableBody>
              </Table>
            </AdminTablePanel>
            <UpstreamRequestLog key={value.attempt} row={value} />
            <div className="mt-3 flex flex-wrap gap-2">
              {value.assets.map((asset, i) => (
                <a
                  key={asset.id}
                  className="inline-flex min-h-8 items-center rounded-[var(--radius-control)] border border-border px-3"
                  href={callLogAssetURL(value, asset.id)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {messages.show}
                  {asset.contentType.startsWith('video/')
                    ? messages.video
                    : asset.contentType.startsWith('audio/')
                      ? messages.audio
                      : messages.image}{' '}
                  {i + 1}
                </a>
              ))}
            </div>
            {value.kind === 'video' &&
              value.businessId.startsWith('media:') &&
              (value.status === 'failed' || value.status === 'uncertain') && (
                <div className="mt-3 border-t border-admin-line pt-3">
                  <MediaTaskActions initialTaskId={value.businessId.slice(6)} />
                </div>
              )}
          </>
        )}
      </EditorBody>
    </EditorDialog>
  )
}
