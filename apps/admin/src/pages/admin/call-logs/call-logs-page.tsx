import { CallAnalytics } from './components/analytics/call-analytics'
import { DispatchTable } from './components/dispatch/dispatch-table'
import {
  callLogMessages as messages,
  upstreamRequestLabels,
  callLogStatuses as statuses,
  callLogOrderStates as orderStates,
  callLogViews as views,
} from '@/i18n/messages/call-logs'
import { useQuery } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { Input } from '@/components/ui/beui/input'
import { FormSelect } from '@/components/ui/form-select'
import { AdminError } from '@/pages/admin/components/request-error'
import { AdminHeading } from '@/pages/admin/components/page-heading'
import { OrderLookup } from '@/pages/admin/billing/components/accounting/accounting'
import { UpstreamRequestReport } from './components/upstream/upstream-request-report'
import { AdminRefresh, AdminSearch } from '@/pages/admin/components/list-layout'
import {
  exportCallLogs,
  exportCallAnalytics,
  exportCallReconciliation,
  exportUpstreamRequests,
  getCallAnalytics,
  listCallLogs,
  listUpstreamRequestReport,
  type CallLog,
  type CallReportFilter,
} from './services/call-logs'

import { CallDetails } from './components/dispatch/call-details'

export function CallLogsAdmin({ userId }: { userId: string }) {
  const [filter, setFilter] = useState<CallReportFilter>({})
  const [page, setPage] = useState(0)
  const [status, setStatus] = useState('')
  const [row, setRow] = useState<CallLog>()
  const [order, setOrder] = useState('')
  const [view, setView] = useState<keyof typeof views>('dispatch')
  const [kind, setKind] = useState('')
  const [orderState, setOrderState] = useState('')
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const { kind: reportKind, ...dispatchFilter } = filter
  const list = useQuery({
    queryKey: ['admin-call-logs', userId, dispatchFilter, page],
    queryFn: ({ signal }) => listCallLogs({ ...dispatchFilter, offset: page * 20 }, signal),
    enabled: view === 'dispatch',
    retry: false,
  })
  const requests = useQuery({
    queryKey: ['admin-upstream-report', userId, filter, page],
    queryFn: ({ signal }) => listUpstreamRequestReport({ ...filter, offset: page * 20 }, signal),
    enabled: view === 'upstream',
    retry: false,
  })
  const stats = useQuery({
    queryKey: ['admin-call-analytics', userId, dispatchFilter],
    queryFn: ({ signal }) => getCallAnalytics(dispatchFilter, signal),
    enabled: view === 'analytics',
    retry: false,
  })
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const str = (key: string) => String(form.get(key) ?? '').trim()
    const to = str('to') ? new Date(str('to')).toISOString() : undefined
    const from = str('from') ? new Date(str('from')).toISOString() : undefined
    setFilter({
      from,
      to,
      request: str('request'),
      channel: str('channel'),
      model: str('model'),
      status: (str('status') || undefined) as CallReportFilter['status'],
      orderState: (str('orderState') || undefined) as CallReportFilter['orderState'],
      kind: view === 'upstream' ? ((kind || undefined) as CallReportFilter['kind']) : reportKind,
    })
    setPage(0)
    setError('')
  }
  const query = view === 'analytics' ? stats : view === 'upstream' ? requests : list
  function runExport(action: () => Promise<void>) {
    setError('')
    setExporting(true)
    void action()
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : messages.exportFailed),
      )
      .finally(() => setExporting(false))
  }
  return (
    <section className="space-y-3">
      <AdminHeading title={views[view]}>
        <AdminRefresh disabled={query.isFetching} onClick={() => void query.refetch()} />
        <FormSelect
          aria-label={messages.view}
          value={view}
          onValueChange={(value) => {
            setView(value as keyof typeof views)
            setPage(0)
            setError('')
          }}
        >
          {Object.entries(views).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </FormSelect>
        {view !== 'analytics' && (
          <Button
            size="sm"
            variant="secondary"
            disabled={exporting || query.isError}
            onClick={() =>
              runExport(() =>
                exportCallReconciliation(view === 'upstream' ? filter : dispatchFilter),
              )
            }
          >
            {messages.exportReconciliation}
          </Button>
        )}
        <Button
          size="sm"
          variant="secondary"
          disabled={exporting || query.isError || (view === 'analytics' && !stats.data)}
          onClick={() => {
            setError('')
            if (view === 'analytics' && stats.data) {
              exportCallAnalytics(stats.data, dispatchFilter)
              return
            }
            runExport(() =>
              view === 'upstream' ? exportUpstreamRequests(filter) : exportCallLogs(dispatchFilter),
            )
          }}
        >
          {view === 'analytics'
            ? messages.exportAnalytics
            : view === 'upstream'
              ? messages.exportRequests
              : messages.exportDispatch}
        </Button>
      </AdminHeading>
      <form onSubmit={apply} className="flex flex-wrap items-center gap-2">
        <AdminSearch aria-label={messages.search} name="request" placeholder={messages.search} />
        <Input
          aria-label={messages.channelId}
          name="channel"
          placeholder={messages.channelId}
          className="w-36"
        />
        <Input
          aria-label={messages.modelId}
          name="model"
          placeholder={messages.modelId}
          className="w-36"
        />
        <Input aria-label={messages.from} name="from" type="datetime-local" />
        <Input aria-label={messages.to} name="to" type="datetime-local" />
        <FormSelect
          aria-label={messages.status}
          name="status"
          value={status}
          onValueChange={setStatus}
        >
          <option value="">{messages.allStatuses}</option>
          {Object.entries(statuses).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </FormSelect>
        <FormSelect
          aria-label={messages.orderState}
          name="orderState"
          value={orderState}
          onValueChange={setOrderState}
        >
          <option value="">{messages.allOrderStates}</option>
          {Object.entries(orderStates).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </FormSelect>
        {view === 'upstream' && (
          <FormSelect aria-label={messages.requestKind} value={kind} onValueChange={setKind}>
            <option value="">{messages.allRequestKinds}</option>
            {Object.entries(upstreamRequestLabels).map(([key, label]) => (
              <option value={key} key={key}>
                {label}
              </option>
            ))}
          </FormSelect>
        )}
        <Button type="submit" size="sm" variant="secondary">
          {messages.filter}
        </Button>
      </form>
      <AdminError error={error || query.error?.message || ''} />
      {view === 'analytics' ? (
        <CallAnalytics data={stats.data} loading={stats.isPending} />
      ) : view === 'upstream' ? (
        <UpstreamRequestReport
          rows={requests.data?.rows ?? []}
          total={requests.data?.total ?? 0}
          page={page}
          busy={requests.isFetching}
          loading={requests.isPending}
          onPage={setPage}
          onDispatch={setRow}
        />
      ) : (
        <DispatchTable
          rows={list.data?.rows ?? []}
          total={list.data?.total ?? 0}
          page={page}
          busy={list.isFetching}
          loading={list.isPending}
          onPage={setPage}
          onDispatch={setRow}
        />
      )}
      {row && (
        <CallDetails
          row={row}
          close={() => setRow(undefined)}
          audit={(id) => {
            setRow(undefined)
            setOrder(id)
          }}
        />
      )}
      {order && <OrderLookup initial={order} close={() => setOrder('')} />}
    </section>
  )
}
