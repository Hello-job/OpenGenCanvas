import { useQuery } from '@tanstack/react-query'
import { listRouteHealth } from '../services/route-health'

export function useRouteHealth(userId: string) {
  return useQuery({
    queryKey: ['admin-route-health', userId],
    queryFn: ({ signal }) => listRouteHealth(signal),
    select: (rows) => new Map(rows.map((row) => [row.channelModelId ?? row.connectionId, row])),
    retry: false,
    refetchInterval: 30000,
    staleTime: 15000,
  })
}
