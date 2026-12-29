import { AdminOverview } from '@/pages/admin/components/overview'
import type { components } from '@opengencanvas/contracts'
import { callLogMessages as messages } from '@/i18n/messages/call-logs'
import { Table, TableBody, TableCell, TableHead, TableHeader } from '@/components/ui/table'
import { AdminTablePanel } from '@/pages/admin/components/list-layout'
import { duration } from '../../utils/format'

export function CallAnalytics({
  data,
  loading,
}: {
  data: components['schemas']['CallAnalytics'] | undefined
  loading: boolean
}) {
  return (
    <>
      {data && (
        <>
          <AdminOverview
            items={[
              { label: messages.dailyUsers, value: data.dau },
              { label: messages.weeklyUsers, value: data.wau },
              { label: messages.monthlyUsers, value: data.mau },
            ]}
          />
          <dl className="admin-stat-grid mb-5 grid gap-4 rounded-content bg-panel p-5">
            <div>
              <dt>{messages.dispatched}</dt>
              <dd>{data.requests}</dd>
            </div>
            <div>
              <dt>{messages.activeUsers}</dt>
              <dd>{data.activeUsers}</dd>
            </div>
            <div>
              <dt>{messages.latencyPercentiles}</dt>
              <dd>
                {duration(data.p50DurationMs)} / {duration(data.p95DurationMs)}
              </dd>
            </div>
            <div>
              <dt>{messages.phaseSamples}</dt>
              <dd>{data.phaseSamples}</dd>
            </div>
            <div>
              <dt>{messages.queueP95}</dt>
              <dd>{duration(data.queueP95Ms)}</dd>
            </div>
            <div>
              <dt>{messages.providerP95}</dt>
              <dd>{duration(data.providerP95Ms)}</dd>
            </div>
            <div>
              <dt>{messages.archiveP95}</dt>
              <dd>{duration(data.archiveP95Ms)}</dd>
            </div>
          </dl>
        </>
      )}
      <AdminTablePanel
        label={messages.modelAnalytics}
        empty={!data?.models.length}
        loading={loading}
      >
        <Table>
          <TableHeader>
            <tr>
              <TableHead>{messages.model}</TableHead>
              <TableHead>{messages.dispatched}</TableHead>
              <TableHead>{messages.userCount}</TableHead>
              <TableHead>{messages.latencyP50}</TableHead>
              <TableHead>{messages.latencyP95}</TableHead>
            </tr>
          </TableHeader>
          <TableBody>
            {data?.models.map((m) => (
              <tr key={m.modelId}>
                <TableCell>{m.modelName || m.modelId}</TableCell>
                <TableCell>{m.requests}</TableCell>
                <TableCell>{m.activeUsers}</TableCell>
                <TableCell>{duration(m.p50DurationMs)}</TableCell>
                <TableCell>{duration(m.p95DurationMs)}</TableCell>
              </tr>
            ))}
          </TableBody>
        </Table>
      </AdminTablePanel>
    </>
  )
}
