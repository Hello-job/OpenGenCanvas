import type { components } from '@openmera/contracts'
import { accountRequest } from '@openmera/client/services/api/auth'
type Schema = components['schemas']
export function submitListings(input: Schema['ListingBatch'], preview: boolean) {
  return accountRequest<{ items: Schema['ListingResult'][] }>(
    'admin/retail/listings' + (preview ? '/preview' : ''),
    input,
  )
}
