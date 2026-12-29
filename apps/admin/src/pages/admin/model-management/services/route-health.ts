import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
export const listRouteHealth = (signal?: AbortSignal) =>
  accountRequest<components['schemas']['RouteHealth'][]>('admin/route-health', undefined, 'GET', {
    signal,
  })
