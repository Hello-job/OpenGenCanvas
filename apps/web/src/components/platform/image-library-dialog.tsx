import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import { useInfiniteQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { listMediaAssets } from '@/services/api/media-assets'
export function ImageLibraryDialog({
  userId,
  scopeId,
  open,
  onOpenChange,
  onPick,
  exclude = [],
  disabled = false,
  container,
}: {
  userId: string
  scopeId: string
  open: boolean
  onOpenChange: (v: boolean) => void
  onPick: (asset: ImageAsset) => void
  exclude?: string[]
  disabled?: boolean
  container?: HTMLElement | null
}) {
  const query = useInfiniteQuery({
    queryKey: ['image-tool-library', userId, scopeId],
    queryFn: ({ pageParam, signal }) => listMediaAssets(scopeId, 'image', pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: open,
    retry: false,
  })
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal container={container}>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-3 top-[8vh] z-50 mx-auto flex max-h-[84vh] max-w-4xl flex-col rounded-[var(--radius-dialog)] border border-border bg-popover p-5 text-sm text-foreground"
        >
          <div className="mb-4 flex items-center justify-between">
            <Dialog.Title>素材库</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton aria-label="关闭素材库">
                <X />
              </IconButton>
            </Dialog.Close>
          </div>
          <div className="min-h-0 overflow-y-auto">
            <FormError>{query.error?.message}</FormError>
            {query.isPending && <Spinner aria-label="正在读取素材" />}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {query.data?.pages
                .flatMap((page) => page.items)
                .map((item) =>
                  item.kind === 'image' ? (
                    <Button
                      type="button"
                      key={item.asset.id}
                      variant="ghost"
                      aria-label="选择参考图"
                      disabled={disabled || exclude.includes(item.asset.id)}
                      className="h-auto w-full overflow-hidden rounded-xl p-0"
                      onClick={() => {
                        onPick(item.asset)
                        onOpenChange(false)
                      }}
                    >
                      <img
                        src={item.asset.url}
                        alt="素材"
                        loading="lazy"
                        className="aspect-square w-full object-cover"
                      />
                    </Button>
                  ) : null,
                )}
            </div>
            {query.hasNextPage && (
              <Button
                variant="ghost"
                disabled={query.isFetching}
                onClick={() => void query.fetchNextPage()}
                className="mt-4"
              >
                更多
              </Button>
            )}
            {query.isError && (
              <Button variant="ghost" onClick={() => void query.refetch()}>
                重试
              </Button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
