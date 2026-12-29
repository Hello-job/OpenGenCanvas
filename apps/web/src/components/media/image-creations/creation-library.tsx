import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import type { DedicatedImageTool } from '@/lib/image-tool/dedicated-tools'
import { useDeferredValue } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Image } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { CreationLayout } from '@/components/platform/creation-toolbar'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { listImageCreations } from '@/lib/image-creations/services/image-creations'
import { creationActive, creationResult, creationTime } from '@/lib/image-creations/results'
import type { ImageCreation } from '@opengencanvas/client/types/image-creations'

import type { ProductTool } from '@opengencanvas/client/lib/product-set/tools'

export function CreationLibrary({
  userId,
  productTool,
  dedicatedTool,
  studioProjectId,
  scopeId,
  onOpen,
  recent = false,
  onAll,
  search = '',
  layout = 'original',
  size = 1,
  showInfo = true,
}: {
  studioProjectId?: string
  dedicatedTool?: DedicatedImageTool
  productTool?: ProductTool
  userId: string
  scopeId: string
  onOpen: (creation: ImageCreation) => void
  recent?: boolean
  onAll?: () => void
  search?: string
  layout?: CreationLayout
  size?: number
  showInfo?: boolean
}) {
  const deferred = useDeferredValue(search)
  const query = useInfiniteQuery({
    queryKey: [
      'image-creations',
      userId,
      scopeId,
      deferred,
      productTool,
      dedicatedTool,
      studioProjectId,
    ],
    queryFn: ({ pageParam, signal }) =>
      listImageCreations(
        scopeId,
        deferred,
        pageParam,
        signal,
        productTool,
        dedicatedTool,
        studioProjectId,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    retry: false,
    refetchInterval: (state) =>
      state.state.data?.pages.some((page) => page.creations.some(creationActive)) ? 2000 : 15000,
  })
  const records = query.data?.pages.flatMap((page) => page.creations) ?? []
  return (
    <section aria-label={recent ? '最近创作' : '我的创作'} className="space-y-5 p-4 pt-2">
      {recent ? (
        <div className="flex items-center justify-between border-t border-line pt-5">
          <span>最近创作</span>
          <Button variant="ghost" size="sm" onClick={onAll}>
            查看全部
          </Button>
        </div>
      ) : null}
      <FormError>{query.error?.message}</FormError>
      {query.isError && (
        <Button variant="ghost" onClick={() => void query.refetch()}>
          重新读取
        </Button>
      )}
      {query.isPending ? (
        <Spinner aria-label="读取创作中" />
      ) : (
        <div
          className={cn(
            'grid items-start gap-4',
            recent
              ? 'grid-cols-1 sm:grid-cols-2'
              : layout === 'rows'
                ? 'grid-cols-1'
                : [
                    'grid-cols-2 xl:grid-cols-4 2xl:grid-cols-5',
                    'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4',
                    'grid-cols-1 xl:grid-cols-2',
                  ][size],
          )}
        >
          {(recent ? records.slice(0, 2) : records).map((record) => (
            <CreationCard
              key={record.id}
              creation={record}
              onOpen={() => onOpen(record)}
              recent={recent}
              layout={layout}
              showInfo={showInfo}
              size={size}
            />
          ))}
        </div>
      )}
      {!query.isPending && !query.isError && !records.length && !recent && (
        <div className="grid min-h-60 place-items-center">
          <Image aria-label="暂无创作" className="size-12 text-muted-foreground" />
        </div>
      )}
      {!recent && query.hasNextPage && (
        <div className="flex justify-center">
          <Button
            variant="secondary"
            disabled={query.isFetching}
            onClick={() => void query.fetchNextPage()}
          >
            加载更多
          </Button>
        </div>
      )}
    </section>
  )
}
function CreationCard({
  creation,
  onOpen,
  recent,
  layout,
  showInfo,
  size,
}: {
  creation: ImageCreation
  onOpen: () => void
  recent: boolean
  layout: CreationLayout
  showInfo: boolean
  size: number
}) {
  const version = creationResult(creation)
  const latest = creation.versions[0]
  const images = version?.tasks.filter((task) => task.result).slice(0, recent ? 3 : 4) ?? []
  const active = creationActive(creation)
  const done = latest?.tasks.filter((task) => task.status === 'succeeded').length ?? 0
  const failed = latest?.tasks.some(
    (task) => task.status === 'failed' || task.status === 'uncertain',
  )
  return (
    <Button
      variant="media"
      pressScale={1}
      onClick={onOpen}
      aria-label={`打开创作：${creation.title}`}
      className={cn(
        'block h-auto w-full min-w-0 overflow-hidden rounded-xl p-0 text-left',
        layout === 'rows' && 'flex justify-start gap-4 pr-3',
      )}
    >
      <span
        className={cn(
          'grid overflow-hidden rounded-xl bg-field',
          recent ? 'aspect-[3/1] grid-cols-3' : images.length > 1 ? 'grid-cols-2 grid-rows-2' : '',
          layout === 'rows'
            ? ['size-24 shrink-0', 'size-32 shrink-0', 'size-44 shrink-0'][size]
            : 'w-full',
          layout !== 'original' && !recent && 'aspect-square',
        )}
        style={
          layout === 'original' && !recent && images.length !== 1
            ? {
                aspectRatio: images[0]?.result
                  ? `${images[0].result.width} / ${images[0].result.height}`
                  : '1 / 1',
              }
            : undefined
        }
      >
        {images.length ? (
          images.map((task) => (
            <img
              key={task.id}
              src={task.result!.url}
              alt=""
              loading="lazy"
              className={cn(
                'min-h-0 object-cover',
                layout === 'original' && images.length === 1 ? 'h-auto w-full' : 'size-full',
              )}
            />
          ))
        ) : (
          <span className="col-span-full row-span-full grid place-items-center">
            {active ? (
              <Spinner aria-label="生成中" />
            ) : (
              <Image className="size-12 text-muted-foreground" />
            )}
          </span>
        )}
      </span>
      {showInfo && (
        <span className={cn('block min-w-0 flex-1', layout !== 'rows' && 'px-3 py-3')}>
          <span className="block truncate font-medium">{creation.title}</span>
          <span className="mt-1 flex flex-wrap items-center justify-between gap-2 text-muted-foreground">
            <span>
              V{latest?.number ?? 1} · {latest?.tasks.length ?? 0} 张
              {active ? ` · ${done}/${latest?.tasks.length} 生成中` : failed ? ' · 待处理' : ''}
            </span>
            <time dateTime={creation.updatedAt}>
              {creationTime.format(new Date(creation.updatedAt))}
            </time>
          </span>
        </span>
      )}
    </Button>
  )
}
