import { useInfiniteQuery } from '@tanstack/react-query'
import { listImageToolTasks } from '@/lib/image-tool/services/image-tool'
import { listMediaAssets } from '@/services/api/media-assets'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'

export function useImageReferenceLibrary(
  userId: string,
  scopeId: string,
  mode: 'history' | 'library' | undefined,
  search: string,
) {
  return useInfiniteQuery({
    queryKey: ['image-reference-library', userId, scopeId, mode, search],
    queryFn: async ({
      pageParam,
      signal,
    }): Promise<{ assets: ImageAsset[]; nextCursor: string | null }> => {
      if (mode === 'history') {
        const page = await listImageToolTasks(scopeId, pageParam, 'succeeded', search, signal)
        return {
          assets: page.tasks.flatMap((task) => (task.result ? [task.result] : [])),
          nextCursor: page.nextCursor,
        }
      }
      const page = await listMediaAssets(scopeId, 'image', pageParam, signal)
      return {
        assets: page.items.flatMap((item) => (item.kind === 'image' ? [item.asset] : [])),
        nextCursor: page.nextCursor,
      }
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: !!mode,
    retry: false,
  })
}
