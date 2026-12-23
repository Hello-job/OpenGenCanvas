import { useQuery } from '@tanstack/react-query'
import { listModelTrials } from '../services/trials'
export function useModelTrials(actor: string, id: string) {
  return useQuery({
    queryKey: ['admin-model-trials', actor, id],
    queryFn: () => listModelTrials(id),
    gcTime: 0,
    retry: false,
    refetchInterval: (q) =>
      q.state.data?.some((t) => ['queued', 'submitting', 'processing', 'saving'].includes(t.status))
        ? 2500
        : false,
  })
}
