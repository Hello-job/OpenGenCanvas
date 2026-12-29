import { workspaceMessages as w } from '@/i18n/messages/workspace'
import { AdminActions } from '../components/actions-menu'
import { SlidersHorizontal, Download, FileSpreadsheet, ReceiptText } from 'lucide-react'
import { DispatchSummary } from './components/analytics/dispatch-summary'
import { SegmentedFilter } from '@/pages/admin/components/segmented-filter'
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
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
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
  const [expanded, setExpanded] = useState(false)
  const [fromInput, setFromInput] = useState('')
  const [toInput, setToInput] = useState('')
  const [period, setPeriod] = useState<'day' | 'week' | 'custom'>('week')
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
    enabled: view !== 'upstream',
    retry: false,
  })
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const str = (key: string) => String(form.get(key) ?? '').trim()
    const to = str('to') ? new Date(str('to')).toISOString() : undefined
    const from = str('from') ? new Date(str('from')).toISOString() : undefined
    const nextPeriod = from || to ? 'custom' : period === 'day' ? 'day' : 'week'
    setPeriod(nextPeriod)
    setFilter({
      from: nextPeriod === 'day' ? new Date(Date.now() - 86400000).toISOString() : from,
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
    <>
      <AdminHeading title={views.dispatch}>
        <AdminRefresh
          disabled={query.isFetching}
          onClick={() => {
            void query.refetch()
            if (view === 'dispatch') void stats.refetch()
          }}
        />
        <AdminActions
          label={w.exportData}
          triggerIcon={Download}
          disabled={exporting || query.isError || (view === 'analytics' && !stats.data)}
          actions={[
            {
              label:
                view === 'analytics'
                  ? messages.exportAnalytics
                  : view === 'upstream'
                    ? messages.exportRequests
                    : messages.exportDispatch,
              icon: FileSpreadsheet,
              onSelect: () => {
                setError('')
                if (view === 'analytics') {
                  if (stats.data) exportCallAnalytics(stats.data, dispatchFilter)
                  return
                }
                runExport(() =>
                  view === 'upstream'
                    ? exportUpstreamRequests(filter)
                    : exportCallLogs(dispatchFilter),
                )
              },
            },
            ...(view === 'analytics'
              ? []
              : [
                  {
                    label: messages.exportReconciliation,
                    icon: ReceiptText,
                    onSelect: () =>
                      runExport(() =>
                        exportCallReconciliation(view === 'upstream' ? filter : dispatchFilter),
                      ),
                  },
                ]),
          ]}
        />
      </AdminHeading>
      <SegmentedFilter
        label={messages.view}
        value={view}
        options={Object.entries(views).map(([value, label]) => ({
          value: value as keyof typeof views,
          label,
        }))}
        onChange={(value) => {
          setView(value)
          setPage(0)
          setError('')
        }}
      />

      {view === 'dispatch' &&
        (stats.isError ? (
          <AdminError error={messages.statsError} retry={() => void stats.refetch()} />
        ) : (
          <DispatchSummary data={stats.data} />
        ))}
      <form onSubmit={apply} className="admin-toolbar mb-3 flex flex-wrap items-center gap-2">
        <SegmentedFilter
          label={messages.period}
          options={[
            { value: 'day', label: messages.day },
            { value: 'week', label: messages.week },
            { value: 'custom', label: messages.custom },
          ]}
          value={period}
          onChange={(value) => {
            if (value === 'custom') {
              setExpanded(true)
              return
            }
            setFromInput('')
            setToInput('')
            setPeriod(value)
            setPage(0)
            setFilter((previous) => ({
              ...previous,
              from: value === 'day' ? new Date(Date.now() - 86400000).toISOString() : undefined,
              to: undefined,
            }))
          }}
        />
        <div className="ms-auto flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
          <AdminSearch aria-label={messages.search} name="request" placeholder={messages.search} />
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
          <Button
            size="sm"
            variant="outline"
            aria-expanded={expanded}
            aria-controls="log-filters"
            onClick={() => setExpanded((value) => !value)}
            className={
              filter.channel ||
              filter.model ||
              filter.orderState ||
              filter.kind ||
              period === 'custom'
                ? 'border-admin-outline bg-admin-tint text-admin-emphasis'
                : undefined
            }
          >
            <SlidersHorizontal className="size-3.5" aria-hidden />
            {messages.moreFilters}
          </Button>
          <Button type="submit" size="sm" variant="primary">
            {messages.filter}
          </Button>
        </div>
        <div
          id="log-filters"
          hidden={!expanded}
          className="flex w-full flex-wrap items-center gap-2 rounded-navigation bg-field p-2 [&>span]:w-auto"
        >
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
          <Input
            value={fromInput}
            onChange={(event) => setFromInput(event.target.value)}
            aria-label={messages.from}
            name="from"
            type="datetime-local"
          />
          <Input
            value={toInput}
            onChange={(event) => setToInput(event.target.value)}
            aria-label={messages.to}
            name="to"
            type="datetime-local"
          />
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
        </div>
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
    </>
  )
}
