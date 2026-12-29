import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { Image } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useImageReferenceLibrary } from '../../hooks/use-image-reference-library'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'

export function ReferenceMediaGrid({
  userId,
  scopeId,
  mode,
  search,
  disabled,
  selected,
  onSelect,
}: {
  userId: string
  scopeId: string
  mode: 'history' | 'library'
  search: string
  disabled: boolean
  selected: ImageAsset[]
  onSelect: (asset: ImageAsset) => void
}) {
  const query = useImageReferenceLibrary(userId, scopeId, mode, search)
  return (
    <>
      <FormError>{query.error?.message}</FormError>
      {query.isError && (
        <Button variant="ghost" onClick={() => void query.refetch()}>
          重新读取
        </Button>
      )}
      {query.isPending ? (
        <div className="grid h-64 place-items-center">
          <Spinner aria-label="读取图片中" />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 2xl:grid-cols-4">
          {query.data?.pages
            .flatMap((page) => page.assets)
            .map((asset) => (
              <Button
                key={asset.id}
                type="button"
                variant="ghost"
                pressScale={1}
                aria-label="选择参考图"
                disabled={disabled || selected.some((item) => item.id === asset.id)}
                className="h-auto w-full overflow-hidden rounded-xl bg-surface-raised p-0"
                onClick={() => onSelect(asset)}
              >
                <img
                  src={asset.url}
                  alt=""
                  loading="lazy"
                  className="aspect-square w-full object-cover"
                />
              </Button>
            ))}
        </div>
      )}
      {query.data?.pages.every((page) => !page.assets.length) && (
        <div className="grid h-64 place-items-center">
          <Image aria-label="暂无图片" className="size-12 text-muted-foreground" />
        </div>
      )}
      {query.hasNextPage && (
        <div className="mt-5 flex justify-center">
          <Button
            variant="ghost"
            disabled={query.isFetching}
            onClick={() => void query.fetchNextPage()}
          >
            更多
          </Button>
        </div>
      )}
    </>
  )
}
