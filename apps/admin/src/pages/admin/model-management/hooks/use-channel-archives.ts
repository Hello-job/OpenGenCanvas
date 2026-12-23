import { useInfiniteQuery } from '@tanstack/react-query'
import { listChannelArchives } from '../services/model-admin'

export function useChannelArchives(actor: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['channel-archives', actor],
    enabled,
    retry: false,
    gcTime: 0,
    initialPageParam: '',
    queryFn: ({ pageParam }) => listChannelArchives(pageParam),
    getNextPageParam: (rows) => (rows.length === 20 ? rows.at(-1)?.id : undefined),
  })
}
