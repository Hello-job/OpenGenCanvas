import { useQuery } from '@tanstack/react-query'
import { getAgentUsage } from '@/pages/agent'

export function useAgentUsage(userId: string) {
  return useQuery({
    queryKey: ['agent-usage', userId],
    queryFn: ({ signal }) => getAgentUsage(signal),
    staleTime: 0,
    retry: false,
  })
}
