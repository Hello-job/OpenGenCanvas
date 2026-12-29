import type { components, paths } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'

type Schema = components['schemas']
const base = 'admin/credits/'
export const history = (subject: string, page: number, signal?: AbortSignal) =>
  accountRequest<Schema['SalesChange'][]>(
    base + 'sales/history?' + new URLSearchParams({ subject, offset: String(page * 20) }),
    undefined,
    'GET',
    { signal },
  )
export const audit = (order: string, signal?: AbortSignal) =>
  accountRequest<Schema['OrderAudit']>(
    base + 'order-audit?' + new URLSearchParams({ order }),
    undefined,
    'GET',
    { signal },
  )
export const statement = (input: Schema['StatementInput']) =>
  accountRequest<Schema['StatementResult']>(base + 'supplier-statement', input, 'POST')

export const purchaseIssues = (
  channel: string,
  state: string,
  page: number,
  signal?: AbortSignal,
) =>
  accountRequest<Schema['PurchaseIssuesPage']>(
    base + 'purchase-issues?' + new URLSearchParams({ channel, state, offset: String(page * 20) }),
    undefined,
    'GET',
    { signal },
  )

export const checkProviderLogs = (ids: string[]) =>
  accountRequest<
    paths['/api/v1/admin/credits/provider-log-review']['post']['responses'][200]['content']['application/json']
  >(base + 'provider-log-review', { ids }, 'POST')

export const providerLogStatusLabels = {
  matched: '已匹配回执',
  not_found: '未找到回执',
  cooldown: '查询间隔未到',
  unsupported: '该线路不支持补查',
  unavailable: '暂无法补查',
}

export const checkProviderAttempts = (items: Schema['ProviderAttemptRef'][]) =>
  accountRequest<
    paths['/api/v1/admin/credits/provider-attempt-review']['post']['responses'][200]['content']['application/json']
  >(base + 'provider-attempt-review', { items }, 'POST')
