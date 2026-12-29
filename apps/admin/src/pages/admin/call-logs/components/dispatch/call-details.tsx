import { callLogMessages as messages, callLogStatuses as statuses } from '@/i18n/messages/call-logs'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { AdminError } from '@/pages/admin/components/request-error'
import { EditorBody, EditorDialog } from '@/pages/admin/components/editor-dialog'
import { MediaTaskActions } from '@/pages/admin/media-tasks/components/media-task-actions'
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
            <dl className="admin-detail-list grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-menu bg-field p-4 wrap-anywhere">
              <dt>{messages.businessId}</dt>
              <dd className="break-all">{value.businessId}</dd>
              {value.orderId && (
                <>
                  <dt>{messages.creditOrder}</dt>
                  <dd className="flex flex-wrap items-center gap-2">
                    <Button
                      className="h-auto max-w-full text-start break-all whitespace-normal"
                      size="sm"
                      variant="ghost"
                      onClick={() => audit(value.orderId!)}
                    >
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
            <section className="my-4">
              <h3 className="mb-1">{messages.dispatchHistory}</h3>
              <ol className="divide-y divide-admin-line">
                {[...value.attempts]
                  .sort((a, b) => a.attempt - b.attempt)
                  .map((attempt) => (
                    <li key={attempt.attempt} className="grid gap-2 py-2 wrap-anywhere">
                      <div className="flex flex-wrap justify-between gap-2">
                        <span>
                          #{attempt.attempt}　{attempt.connectionName ?? attempt.connectionId}
                        </span>
                        <span>
                          {statuses[attempt.status]} {attempt.reason}
                        </span>
                      </div>
                      <dl className="admin-detail-list grid grid-cols-2 gap-2 tabular-nums sm:grid-cols-4">
                        {(
                          [
                            [messages.duration, attempt.durationMs],
                            [messages.queue, attempt.queueMs],
                            [messages.provider, attempt.providerMs],
                            [messages.archive, attempt.archiveMs],
                          ] as const
                        ).map(([label, ms]) => (
                          <div key={label}>
                            <dt>{label}</dt>
                            <dd>{duration(ms)}</dd>
                          </div>
                        ))}
                      </dl>
                      {attempt.upstreamRequestId && (
                        <span className="text-xs text-muted-foreground">
                          {messages.upstreamId}　{attempt.upstreamRequestId}
                        </span>
                      )}
                    </li>
                  ))}
              </ol>
            </section>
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
