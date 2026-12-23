import type { components } from '@openmera/contracts'
import { accountRequest } from '@openmera/client/services/api/auth'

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
