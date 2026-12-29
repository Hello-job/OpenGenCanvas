import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
type Schema = components['schemas']
export function submitListings(input: Schema['ListingBatch'], preview: boolean) {
  return accountRequest<{ items: Schema['ListingResult'][] }>(
    'admin/retail/listings' + (preview ? '/preview' : ''),
    input,
  )
}
