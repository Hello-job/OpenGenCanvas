import { useQuery } from '@tanstack/react-query'
import { getMemorySetting } from '../services/agent-memory'
export function useAgentMemory() {
  return useQuery({
    queryKey: ['agent-memory-setting'],
    queryFn: ({ signal }) => getMemorySetting(signal),
    retry: false,
    staleTime: 0,
  })
}
