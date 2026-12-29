import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'

type Schema = components['schemas']

export function readFinance(
  days: number,
  signal?: AbortSignal,
  filters: Record<string, string> = {},
) {
  return accountRequest<Schema['CreditFinance']>(
    'admin/credits/finance?' + new URLSearchParams({ ...filters, days: String(days) }),
    undefined,
    'GET',
    { signal },
  )
}
