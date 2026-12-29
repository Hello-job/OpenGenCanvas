import { callLogMessages as messages } from '@/i18n/messages/call-logs'
import type { components, operations } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'

export type CallLogFilter = NonNullable<operations['listAdminCallLogs']['parameters']['query']>
export type CallLog = components['schemas']['AdminCallLog']
export type UpstreamRequestKind = components['schemas']['UpstreamRequestKind']
export type CallReportFilter = NonNullable<
  operations['listUpstreamRequestReport']['parameters']['query']
>
type UpstreamReport =
  operations['listUpstreamRequestReport']['responses'][200]['content']['application/json']
export type UpstreamReportRow = UpstreamReport['rows'][number]
type CallLogPage = operations['listAdminCallLogs']['responses'][200]['content']['application/json']
type CallRequestPage =
  operations['listAdminCallRequests']['responses'][200]['content']['application/json']

function withQuery(path: string, filter: CallReportFilter) {
  const p = new URLSearchParams()
  for (const [key, value] of Object.entries(filter)) {
    if (value !== undefined && value !== '') p.set(key, String(value))
  }
  return `admin/api-call-logs${path}?${p}`
}

export function listCallLogs(filter: CallLogFilter, signal: AbortSignal) {
  return accountRequest<CallLogPage>(withQuery('', filter), undefined, 'GET', { signal })
}

export function listUpstreamRequestReport(filter: CallReportFilter, signal: AbortSignal) {
  return accountRequest<UpstreamReport>(withQuery('/upstream', filter), undefined, 'GET', {
    signal,
  })
}

export async function getCallAnalytics(filter: CallLogFilter, signal: AbortSignal) {
  const result = await accountRequest<components['schemas']['CallAnalytics']>(
    withQuery('/analytics', filter),
    undefined,
    'GET',
    { signal },
  )
  // Empty reporting periods can serialize the model breakdown as null.
  return { ...result, models: result.models ?? [] }
}

function reference(row: CallLog) {
  return new URLSearchParams({ business: row.businessId, attempt: String(row.attempt) })
}

export function getCallLogDetail(row: CallLog, signal: AbortSignal) {
  return accountRequest<components['schemas']['AdminCallLogDetail']>(
    'admin/api-call-logs/detail?' + reference(row),
    undefined,
    'GET',
    { signal },
  )
}

export function listCallRequests(
  row: CallLog,
  kind: UpstreamRequestKind | '',
  before: string | undefined,
  signal: AbortSignal,
) {
  const query = reference(row)
  if (kind) query.set('kind', kind)
  if (before) query.set('before', before)
  return accountRequest<CallRequestPage>(
    'admin/api-call-logs/requests?' + query,
    undefined,
    'GET',
    {
      signal,
    },
  )
}

export function callLogAssetURL(row: CallLog, id: string) {
  return `/api/v1/admin/api-call-logs/asset/${encodeURIComponent(id)}?${reference(row)}`
}

export async function exportCallLogs(filter: CallLogFilter) {
  return exportReport('/export', filter, 'api-call-logs.csv')
}

export async function exportUpstreamRequests(filter: CallReportFilter) {
  return exportReport('/upstream/export', filter, 'upstream-requests.csv')
}

export async function exportCallReconciliation(filter: CallReportFilter) {
  return exportReport('/reconciliation/export', filter, 'call-reconciliation.csv')
}

async function exportReport(path: string, filter: CallReportFilter, filename: string) {
  const response = await sessionFetch('/api/v1/' + withQuery(path, filter), {
    credentials: 'same-origin',
  })
  if (!response.ok)
    throw new Error(response.status === 400 ? messages.exportTooLarge : messages.exportFailed)
  download(await response.blob(), filename)
}

export function exportCallAnalytics(
  stats: components['schemas']['CallAnalytics'],
  filter: CallLogFilter,
) {
  const rows = [
    [
      messages.from,
      messages.to,
      messages.filterChannel,
      messages.filterModel,
      messages.status,
      messages.keyword,
    ],
    [filter.from, filter.to, filter.channel, filter.model, filter.status, filter.request],
    [
      messages.dailyUsers,
      messages.weeklyUsers,
      messages.monthlyUsers,
      messages.dispatchCount,
      messages.userCount,
      messages.latencyP50Ms,
      messages.latencyP95Ms,
    ],
    [
      stats.dau,
      stats.wau,
      stats.mau,
      stats.requests,
      stats.activeUsers,
      stats.p50DurationMs,
      stats.p95DurationMs,
    ],
    [
      messages.modelKey,
      messages.model,
      messages.dispatchCount,
      messages.userCount,
      messages.latencyP50Ms,
      messages.latencyP95Ms,
    ],
    ...stats.models.map((m) => [
      m.modelId,
      m.modelName,
      m.requests,
      m.activeUsers,
      m.p50DurationMs,
      m.p95DurationMs,
    ]),
  ]
  const cell = (value: string | number | undefined) => {
    const text = String(value ?? '')
    const safe = /^[\s]*[=+@-]|[\t\r\n]/.test(text) ? "'" + text : text
    return '"' + safe.replaceAll('"', '""') + '"'
  }
  const payload = rows.map((row) => row.map(cell).join(',')).join('\r\n')
  download(
    new Blob(['\uFEFF', payload], { type: 'text/csv;charset=utf-8' }),
    'api-call-analytics.csv',
  )
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
