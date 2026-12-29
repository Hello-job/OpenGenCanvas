import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Download, FolderOpen, Music2, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { cn } from '@opengencanvas/ui/lib/utils'
import { PlatformLayout } from '@/layouts/platform-layout'
import { listMediaAssets } from '@/services/api/media-assets'
import type { User } from '@/lib/auth'
import type { MediaKind, MediaLibraryItem } from '@/types/media'

const kinds = [
  ['image', '图片'],
  ['video', '视频'],
  ['audio', '音频'],
] as const
const stamp = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
export function AssetsPage({
  user,
  scopeId,
  initialKind = 'image',
}: {
  user: User
  scopeId: string
  initialKind?: MediaKind
}) {
  const [kind, setKind] = useState<MediaKind>(initialKind)
  const [selected, setSelected] = useState<MediaLibraryItem | null>(null)
  const query = useInfiniteQuery({
    queryKey: ['media-library', user.id, scopeId, kind],
    queryFn: ({ pageParam, signal }) => listMediaAssets(scopeId, kind, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (p) => p.nextCursor,
    retry: false,
  })
  const assets = query.data?.pages.flatMap((p) => p.items)
  return (
    <PlatformLayout user={user} scopeId={scopeId}>
      <main className="mx-auto w-full max-w-[1600px] space-y-5 px-4 py-8 md:px-8">
        <h1 className="font-semibold">资产库</h1>
        <div role="group" aria-label="素材类型" className="flex gap-1">
          {kinds.map(([key, label]) => (
            <Button
              key={key}
              variant="ghost"
              aria-pressed={kind === key}
              onClick={() => setKind(key)}
              className={cn('h-9 rounded-full px-4', kind === key && 'bg-nav-active')}
            >
              {label}
            </Button>
          ))}
        </div>
        {query.isError && (
          <>
            <FormError>{query.error.message}</FormError>
            <Button onClick={() => void query.refetch()}>重试</Button>
          </>
        )}
        {query.isPending && <span role="status">读取中…</span>}
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
          {assets?.map((item, i) => (
            <button
              key={item.asset.id}
              type="button"
              aria-label={'预览素材 ' + (i + 1)}
              onClick={() => setSelected(item)}
              className="overflow-hidden rounded-2xl bg-card text-left hover:bg-field focus-visible:outline-offset-2"
            >
              <div className="grid aspect-video place-items-center bg-field">
                {item.kind === 'image' ? (
                  <img
                    loading="lazy"
                    alt=""
                    src={item.asset.url}
                    className="size-full object-cover"
                  />
                ) : item.kind === 'video' ? (
                  <video
                    muted
                    playsInline
                    preload="metadata"
                    src={item.asset.url}
                    className="size-full object-cover"
                  />
                ) : (
                  <Music2 className="size-3.5" />
                )}
              </div>
              <span className="flex items-center justify-between gap-2 px-3 py-3">
                <time dateTime={item.asset.createdAt}>
                  {stamp.format(new Date(item.asset.createdAt))}
                </time>
                <span className="text-soft">
                  {item.kind !== 'audio'
                    ? `${item.asset.width} × ${item.asset.height}`
                    : item.asset.contentType}
                </span>
              </span>
            </button>
          ))}
        </div>
        {assets?.length === 0 && (
          <FolderOpen
            aria-label="暂无素材"
            className="mx-auto mt-16 size-8 text-muted-foreground"
          />
        )}
        {query.hasNextPage && (
          <Button disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
            加载更多
          </Button>
        )}
        <Dialog.Root
          open={!!selected}
          onOpenChange={(v) => {
            if (!v) setSelected(null)
          }}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
            <Dialog.Content
              aria-describedby={undefined}
              className="fixed inset-4 z-50 m-auto flex max-h-[80dvh] max-w-4xl flex-col gap-3 rounded-3xl bg-popover p-4 text-sm"
            >
              <header className="flex items-center gap-3">
                <Dialog.Title className="mr-auto">素材预览</Dialog.Title>
                {selected && (
                  <a
                    href={selected.asset.url}
                    download
                    aria-label="下载素材"
                    className="grid size-9 place-items-center rounded-lg hover:bg-accent"
                  >
                    <Download className="size-3.5" />
                  </a>
                )}
                <Dialog.Close asChild>
                  <IconButton aria-label="关闭预览">
                    <X />
                  </IconButton>
                </Dialog.Close>
              </header>
              {selected && (
                <div className="grid min-h-0 flex-1 place-items-center overflow-hidden">
                  {selected.kind === 'image' ? (
                    <img
                      alt="素材预览"
                      src={selected.asset.url}
                      className="size-full object-contain"
                    />
                  ) : selected.kind === 'video' ? (
                    // oxlint-disable-next-line jsx-a11y/media-has-caption -- The user's original media has no separate caption track in the asset contract.
                    <video
                      aria-label="视频预览"
                      controls
                      playsInline
                      src={selected.asset.url}
                      className="size-full object-contain"
                    />
                  ) : (
                    // oxlint-disable-next-line jsx-a11y/media-has-caption -- The library serves the original audio without a transcript track.
                    <audio aria-label="音频预览" controls src={selected.asset.url} />
                  )}
                </div>
              )}
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </main>
    </PlatformLayout>
  )
}
