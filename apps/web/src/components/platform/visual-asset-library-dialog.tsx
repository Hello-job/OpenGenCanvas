import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useEffect, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Film, X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@opengencanvas/ui/components/ui/beui/select'
import { cn } from '@opengencanvas/ui/lib/utils'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { listMediaAssets } from '@/services/api/media-assets'
import type { MediaLibraryItem } from '@/types/media'
type VisualAsset = Exclude<MediaLibraryItem, { kind: 'audio' }>

export function VisualAssetLibraryDialog({
  open,
  onOpenChange,
  userId,
  scopeId,
  disabled,
  onPick,
  confirmSelection = false,
  mixed = false,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  userId: string
  scopeId: string
  disabled: boolean
  confirmSelection?: boolean
  mixed?: boolean
  onPick: (item: VisualAsset) => void
}) {
  const [kind, setKind] = useState<'image' | 'video'>(mixed ? 'image' : 'video')
  const label = kind === 'video' ? '视频' : '图片'
  const query = useInfiniteQuery({
    queryKey: [kind + '-tool-library', userId, scopeId],
    queryFn: ({ pageParam, signal }) => listMediaAssets(scopeId, kind, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: open,
    retry: false,
  })
  const [selected, setSelected] = useState<VisualAsset>()
  const [search, setSearch] = useState('')
  const [days, setDays] = useState('all')
  const [since, setSince] = useState(0)
  const items = (query.data?.pages.flatMap((page) => page.items) ?? []).filter(
    (item): item is VisualAsset => item.kind === kind,
  )
  const needle = search.trim().toLowerCase()
  const visible = items.filter(
    ({ asset }) =>
      new Date(asset.createdAt).getTime() >= since &&
      (asset.id + ' ' + asset.createdAt.slice(0, 10)).toLowerCase().includes(needle),
  )
  const last = items.at(-1)?.asset
  const more = query.hasNextPage && (!since || !last || new Date(last.createdAt).getTime() >= since)
  const { fetchNextPage, isFetching, isError } = query
  useEffect(() => {
    if (open && confirmSelection && needle && more && !visible.length && !isFetching && !isError)
      void fetchNextPage()
  }, [open, confirmSelection, needle, more, visible.length, isFetching, isError, fetchNextPage])
  function changeOpen(next: boolean) {
    if (!next) {
      setSelected(undefined)
      setSearch('')
      setDays('all')
      setSince(0)
      setKind(mixed ? 'image' : 'video')
    }
    onOpenChange(next)
  }
  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-3 top-[8vh] z-50 mx-auto flex max-h-[84vh] max-w-4xl flex-col gap-4 rounded-[var(--radius-dialog)] border border-border bg-popover p-5 text-sm text-foreground"
        >
          <div className="flex items-center justify-between">
            <Dialog.Title>
              {mixed ? '从资产库选择' : confirmSelection ? '选择视频素材' : '参考视频'}
            </Dialog.Title>
            <Dialog.Close asChild>
              <IconButton aria-label={mixed ? '关闭素材库' : '关闭视频素材库'}>
                <X />
              </IconButton>
            </Dialog.Close>
          </div>
          {mixed && (
            <div className="flex gap-1" role="group" aria-label="素材类型">
              {(['image', 'video'] as const).map((k) => (
                <Button
                  key={k}
                  size="sm"
                  variant={k === kind ? 'secondary' : 'ghost'}
                  aria-pressed={k === kind}
                  onClick={() => {
                    setKind(k)
                    setSelected(undefined)
                  }}
                >
                  {k === 'image' ? '图片' : '视频'}
                </Button>
              ))}
            </div>
          )}
          {confirmSelection && (
            <div className="flex items-center gap-2">
              <Input
                aria-label={'搜索' + label + '素材'}
                placeholder="搜索素材编号或日期"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setSelected(undefined)
                }}
              />
              <Select
                value={days}
                onValueChange={(value) => {
                  setDays(value)
                  setSince(value === 'all' ? 0 : Date.now() - Number(value) * 86400000)
                  setSelected(undefined)
                }}
              >
                <SelectTrigger aria-label="素材时间" className="w-36 shrink-0">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="z-[60]">
                  {[
                    ['all', '全部时间'],
                    ['7', '近 7 天'],
                    ['30', '近 30 天'],
                  ].map(([value, label]) => (
                    <SelectItem key={value} value={value} label={label}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="min-h-0 overflow-y-auto">
            <FormError>{query.error?.message}</FormError>
            {query.isPending ? (
              <Spinner aria-label={'读取' + label + '素材中'} />
            ) : !visible.length ? (
              <div className="grid min-h-60 place-items-center">
                <Film
                  aria-label={needle || since ? '无匹配素材' : '暂无' + label + '素材'}
                  className="size-12 text-muted-foreground"
                />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {visible.map((item) => (
                  <Button
                    key={item.asset.id}
                    type="button"
                    variant="ghost"
                    disabled={disabled}
                    aria-label={'选择' + label + ' ' + item.asset.id}
                    aria-pressed={
                      confirmSelection ? selected?.asset.id === item.asset.id : undefined
                    }
                    className={cn(
                      'h-auto w-full flex-col gap-0 overflow-hidden rounded-xl border border-transparent p-0',
                      selected?.asset.id === item.asset.id && 'border-selection',
                    )}
                    onClick={() => {
                      if (confirmSelection) setSelected(item)
                      else {
                        onPick(item)
                        changeOpen(false)
                      }
                    }}
                  >
                    {item.kind === 'image' ? (
                      <img
                        src={item.asset.url}
                        alt="图片素材"
                        loading="lazy"
                        className="aspect-video w-full object-contain"
                      />
                    ) : (
                      <video
                        src={item.asset.url}
                        muted
                        playsInline
                        preload="metadata"
                        className="aspect-video w-full object-contain"
                        aria-label="视频素材"
                      />
                    )}
                    {confirmSelection && (
                      <span className="flex w-full items-center justify-between gap-2 px-2 py-1.5">
                        <span>{item.asset.id.slice(0, 8)}</span>
                        <time dateTime={item.asset.createdAt}>
                          {item.asset.createdAt.slice(0, 10)}
                        </time>
                      </span>
                    )}
                  </Button>
                ))}
              </div>
            )}
            {more && (
              <Button
                type="button"
                variant="ghost"
                disabled={query.isFetching}
                onClick={() => void query.fetchNextPage()}
              >
                更多
              </Button>
            )}
            {query.isError && (
              <Button type="button" variant="ghost" onClick={() => void query.refetch()}>
                重试
              </Button>
            )}
          </div>
          {confirmSelection && (
            <div className="flex justify-end gap-2 border-t border-border pt-3">
              <Button variant="secondary" onClick={() => changeOpen(false)}>
                取消
              </Button>
              <Button
                disabled={disabled || !selected}
                onClick={() => {
                  if (selected) {
                    onPick(selected)
                    changeOpen(false)
                  }
                }}
              >
                确认
              </Button>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
