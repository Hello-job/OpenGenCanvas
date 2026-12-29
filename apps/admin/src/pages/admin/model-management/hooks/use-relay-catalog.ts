import { useQuery } from '@tanstack/react-query'
import { getRelayCatalog } from '../services/relay-plugins'

export function useRelayCatalog(actor: string) {
  return useQuery({
    queryKey: ['relay-plugins', actor],
    queryFn: getRelayCatalog,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}
