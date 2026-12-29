import { useQuery } from '@tanstack/react-query'
import {
  getToolMedia,
  toolMediaQueryKey,
  toolMediaSource,
} from '@opengencanvas/client/lib/tool-media'

export function useToolMedia() {
  const { data } = useQuery({
    queryKey: toolMediaQueryKey,
    queryFn: ({ signal }) => getToolMedia(signal),
    staleTime: 30_000,
    refetchOnWindowFocus: 'always',
  })
  return (slot: string, fallback: string) => toolMediaSource(data, slot, fallback)
}
