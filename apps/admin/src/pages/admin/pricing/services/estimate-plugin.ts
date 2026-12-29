import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'

export function saveEstimatePlugin(
  modelId: string,
  input: components['schemas']['CreditEstimatePluginUpdate'],
) {
  return accountRequest<components['schemas']['CreditEstimatePlugin']>(
    `admin/credits/prices/${encodeURIComponent(modelId)}/estimate-plugin`,
    input,
    'PUT',
  )
}
