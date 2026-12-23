import { useQuery } from '@tanstack/react-query'
import { accountRequest } from '@openmera/client/services/api/auth'
import type { GatewayItem } from '@/pages/admin/metering/types'

export function useGatewayCatalog(userId: string) {
  return useQuery({
    queryKey: ['admin-gateway-catalog', userId],
    queryFn: ({ signal }) =>
      accountRequest<{ items: GatewayItem[] }>('admin/gateway/catalog', undefined, 'GET', {
        signal,
      }),
    retry: false,
    refetchOnWindowFocus: false,
  })
}
