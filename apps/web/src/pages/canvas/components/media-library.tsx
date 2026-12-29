import { CanvasPreviewImage } from '@/pages/canvas/components/canvas-preview-image'
import { useContext, useState } from 'react'
import { useStore } from 'zustand'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useReactFlow } from '@xyflow/react'
import { Images, Film, Music } from 'lucide-react'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { PersistenceContext, useCanvasEditor } from '@/pages/canvas/components/context'
import { listMediaAssets } from '@/services/api/media-assets'
import type { MediaKind, MediaLibraryItem } from '@/types/media'

export function MediaLibrary() {
  const editor = useCanvasEditor()
  const persistence = useContext(PersistenceContext)
  const flow = useReactFlow()
  const scopeId = useStore(editor.session, (s) => s.scopeId)
  const writable = useStore(editor.session, (s) => s.writable)
  const [open, setOpen] = useState(false)
  const [collection, setCollection] = useState('')
  const [kind, setKind] = useState<MediaKind>('image')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const library = useInfiniteQuery(
    {
      queryKey: ['media-library', ...editor.modelsKey, scopeId, kind, collection],
      queryFn: ({ pageParam, signal }) =>
        listMediaAssets(scopeId!, kind, pageParam, signal, collection),
      initialPageParam: null as string | null,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
      enabled: open && !!scopeId,
      retry: false,
      staleTime: 0,
    },
    editor.queryClient,
  )
  async function insert(item: MediaLibraryItem) {
    if (!persistence || busy || !writable || library.isError) return
    setBusy(true)
    setError('')
    try {
      await persistence.controller.beforeOperation()
      if (!editor.read().writable) throw new Error('画布尚不可编辑')
      const id = crypto.randomUUID()
      editor.commands.insertNode({
        id,
        type: item.kind,
        schemaVersion: 1,
        name: { image: '图片', video: '视频', audio: '音频' }[item.kind],
        position: flow.screenToFlowPosition({
          x: window.innerWidth / 2,
          y: window.innerHeight / 2,
        }),
        data: { text: '', prompt: '', result: item.asset },
      })
      await persistence.controller.flush()
      setOpen(false)
    } catch (cause) {
      await persistence.controller.rejectExternalWrite(cause)
      setError(cause instanceof Error ? cause.message : '插入失败')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          setOpen(next)
          setError('')
        }
      }}
    >
      <Popover.Trigger asChild>
        <IconButton
          aria-label="素材"
          className="size-8 rounded-[var(--radius-control)]"
          disabled={!scopeId}
        >
          <Images />
        </IconButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          sideOffset={12}
          cornerRadius={24}
          className="z-50 w-[min(360px,calc(100vw-24px))] rounded-[var(--radius-dialog)] border border-border bg-popover p-3 text-sm"
        >
          <input
            type="search"
            className="mb-2 h-8 w-full rounded-control bg-field px-2"
            value={collection}
            onChange={(e) => setCollection(e.target.value)}
            maxLength={80}
            placeholder="按完整文件夹名或标签筛选"
          />
          <Select
            value={kind}
            disabled={busy}
            onValueChange={(value) => setKind(value as MediaKind)}
          >
            <SelectTrigger aria-label="素材类型">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="image">图片</SelectItem>
              <SelectItem value="video">视频</SelectItem>
              <SelectItem value="audio">音频</SelectItem>
            </SelectContent>
          </Select>
          {(error || library.error) && (
            <div className="mt-3 flex items-center gap-2">
              <FormError>{error || library.error?.message}</FormError>
              {library.isError && (
                <Button variant="ghost" disabled={busy} onClick={() => void library.refetch()}>
                  重试
                </Button>
              )}
            </div>
          )}
          {library.isPending && (
            <p role="status" className="py-4 text-muted-foreground">
              正在载入…
            </p>
          )}
          <div className="mt-3 grid max-h-80 grid-cols-3 gap-2 overflow-y-auto">
            {library.data?.pages
              .flatMap((page) => page.items)
              .map((item, index) => (
                <Button
                  key={item.asset.id}
                  variant="ghost"
                  disabled={busy || library.isError}
                  aria-label={`${writable ? '插入' : '查看'}${{ image: '图片', video: '视频', audio: '音频' }[item.kind]} ${index + 1}`}
                  className="h-20 overflow-hidden rounded-lg border border-border p-0"
                  onClick={() =>
                    writable
                      ? void insert(item)
                      : void window.open(item.asset.url, '_blank', 'noopener,noreferrer')
                  }
                >
                  {item.kind === 'image' ? (
                    <CanvasPreviewImage
                      asset={item.asset}
                      alt=""
                      loading="lazy"
                      className="size-full object-cover"
                    />
                  ) : item.kind === 'video' ? (
                    <Film className="size-3.5" />
                  ) : (
                    <Music className="size-3.5" />
                  )}
                </Button>
              ))}
          </div>
          {library.hasNextPage && (
            <Button
              variant="ghost"
              className="mt-3 w-full"
              disabled={library.isFetchingNextPage || busy}
              onClick={() => void library.fetchNextPage()}
            >
              更多
            </Button>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
