import type { components } from '@openmera/contracts'
import { accountRequest } from '@openmera/client/services/api/auth'
export const listRouteHealth = (signal?: AbortSignal) =>
  accountRequest<components['schemas']['RouteHealth'][]>('admin/route-health', undefined, 'GET', {
    signal,
  })
