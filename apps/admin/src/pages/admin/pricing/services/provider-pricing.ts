import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'

type Schema = components['schemas']

export function getPricingPolicy(signal?: AbortSignal) {
  return accountRequest<Schema['CreditGlobalPolicy']>(
    'admin/credits/pricing-policy',
    undefined,
    'GET',
    { signal },
  )
}

export function updatePricingPolicy(input: Schema['CreditPolicyUpdate'], publish: boolean) {
  return accountRequest<Schema['CreditPolicyPreview']>(
    publish ? 'admin/credits/pricing-policy' : 'admin/credits/pricing-policy/preview',
    input,
    publish ? 'PUT' : 'POST',
  )
}
