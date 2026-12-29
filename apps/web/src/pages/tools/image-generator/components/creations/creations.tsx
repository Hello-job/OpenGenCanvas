import { ProductHistoryCard, ProductHistoryDetail } from '@/pages/tools/product-set'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { productShotLabel, type ProductTool } from '@opengencanvas/client/lib/product-set/tools'
import { imageToolTitle } from '@/lib/image-tool/styles'
import { useDeferredValue, useRef, useState, type ReactNode } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Grid2X2, Image, Images, List, RefreshCw, Search } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { Input } from '@opengencanvas/ui/components/ui/input'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import { ImageGeneration } from '@/components/ui/beui/image-generation'
import { listImageToolTasks, listProductHistory } from '@/lib/image-tool/services/image-tool'
import { apiErrorMessage } from '@opengencanvas/client/services/api/auth'
import { imageToolStatus, imageToolTaskActive } from '@/lib/image-tool/generation'
import { CreationDetail } from '@/components/media/image-creations/creation-detail'
import { CreationListItem } from '@/components/media/image-creations/creation-list-item'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import type {
  ImageToolReuse,
  ImageToolTask,
  ProductHistoryBatch,
} from '@opengencanvas/client/types/image-tool'

export function ImageToolCreations({
  userId,
  scopeId,
  writable,
  onUsePrompt,
  onReference,
  models,
  onReuse,
  reuseDisabled,
  productSet = false,
  productTool,
  renderActions,
  hideTitle = false,
  legacyOnly = false,
}: {
  userId: string
  scopeId: string
  writable: boolean
  onUsePrompt: (value: string) => void
  onReference: (asset: ImageAsset) => void
  models: ModelTemplate[]
  onReuse: (input: ImageToolReuse) => void
  reuseDisabled: boolean
  productSet?: boolean
  productTool?: ProductTool
  renderActions?: (task: ImageToolTask, tasks: ImageToolTask[]) => ReactNode
  hideTitle?: boolean
  legacyOnly?: boolean
}) {
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [layout, setLayout] = useState<'grid' | 'list'>('grid')
  const [selected, setSelected] = useState<ImageToolTask | null>(null)
  const [selectedBatch, setSelectedBatch] = useState<ProductHistoryBatch | null>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const query = useInfiniteQuery({
    queryKey: [
      'image-tool',
      userId,
      scopeId,
      'tasks',
      status,
      deferredSearch,
      productSet,
      productTool,
      legacyOnly,
    ],
    queryFn: async ({ pageParam, signal }) => {
      if (productSet) {
        const page = await listProductHistory(
          scopeId,
          productTool ?? 'product-set',
          pageParam,
          status,
          deferredSearch,
          signal,
          legacyOnly,
        )
        return { ...page, tasks: page.batches.flatMap((batch) => batch.tasks) }
      }
      const page = await listImageToolTasks(
        scopeId,
        pageParam,
        status,
        deferredSearch,
        signal,
        productSet,
        productTool,
        legacyOnly,
      )
      return { ...page, batches: [] as ProductHistoryBatch[] }
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    retry: false,
    refetchInterval: (q) =>
      q.state.data?.pages.some((page) => page.tasks.some(imageToolTaskActive)) ? 2000 : 15000,
  })
  const tasks = [
    ...new Map(
      query.data?.pages.flatMap((page) => page.tasks).map((task) => [task.id, task]),
    ).values(),
  ]
  const task = tasks.find((item) => item.id === selected?.id) ?? selected
  const batches = [
    ...new Map(
      query.data?.pages.flatMap((page) => page.batches).map((batch) => [batch.id, batch]),
    ).values(),
  ]
  return (
    <section
      aria-label="作品"
      className="flex min-h-0 min-w-0 flex-1 flex-col rounded-2xl bg-panel"
    >
      <div className="flex shrink-0 flex-wrap items-center gap-2 px-5 py-4">
        {!hideTitle && (
          <h2 className="mr-auto flex h-9 items-center gap-2 font-medium">
            <Images className="size-3.5" />
            作品
          </h2>
        )}
        <label
          className={cn(
            'flex h-9 w-40 items-center rounded-lg bg-surface px-2 text-muted-foreground',
            hideTitle && 'mr-auto',
          )}
        >
          <Search className="size-3.5 shrink-0" aria-hidden />
          <Input
            aria-label="搜索作品"
            placeholder="搜索"
            maxLength={100}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-9 border-0 bg-transparent px-2 py-0 focus-visible:outline-none"
          />
        </label>
        <Select
          value={status || 'all'}
          onValueChange={(value) => setStatus(value === 'all' ? '' : value)}
        >
          <SelectTrigger aria-label="筛选作品" className="h-9 w-auto border-transparent bg-surface">
            {(
              {
                active: '生成中',
                succeeded: '已生成',
                failed: '失败',
                uncertain: '待核对',
              } as Record<string, string>
            )[status] ?? '全部'}
          </SelectTrigger>
          <SelectContent>
            {[
              ['all', '全部'],
              ['active', '生成中'],
              ['succeeded', '已生成'],
              ['failed', '失败'],
              ['uncertain', '待核对'],
            ].map(([value, label]) => (
              <SelectItem key={value} value={value} label={label}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div role="group" aria-label="作品布局" className="flex gap-1 rounded-lg bg-surface p-0.5">
          <IconButton
            aria-label="网格布局"
            aria-pressed={layout === 'grid'}
            onClick={() => setLayout('grid')}
            className={cn('size-8', layout === 'grid' && 'bg-contrast/10 ring-1 ring-contrast/20')}
          >
            <Grid2X2 />
          </IconButton>
          <IconButton
            aria-label="列表布局"
            aria-pressed={layout === 'list'}
            onClick={() => setLayout('list')}
            className={cn('size-8', layout === 'list' && 'bg-contrast/10 ring-1 ring-contrast/20')}
          >
            <List />
          </IconButton>
        </div>
        <IconButton
          aria-label="刷新作品"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
          className="bg-surface"
        >
          <RefreshCw
            className={query.isFetching ? 'animate-spin motion-reduce:animate-none' : ''}
          />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
        <FormError>{query.error?.message}</FormError>
        {query.isPending ? (
          <div className="grid min-h-80 place-items-center">
            <Spinner aria-label="读取作品中" />
          </div>
        ) : !tasks.length ? (
          <div className="grid min-h-[55vh] place-items-center rounded-2xl bg-field">
            <Image aria-label="暂无作品" className="size-12 text-muted-foreground" />
          </div>
        ) : productSet ? (
          <div
            aria-label="套图历史"
            className={cn(
              layout === 'list'
                ? 'space-y-2'
                : 'grid grid-cols-1 items-start gap-4 sm:grid-cols-2 2xl:grid-cols-3',
            )}
          >
            {batches.map((batch) => (
              <ProductHistoryCard
                key={batch.id}
                batch={batch}
                layout={layout}
                onOpen={(target) => {
                  returnFocus.current = target
                  setSelectedBatch(batch)
                }}
              />
            ))}
          </div>
        ) : layout === 'list' ? (
          <ul aria-label="生成历史" className="divide-y divide-contrast/[0.06]">
            {tasks.map((item) => (
              <li key={item.id}>
                <CreationListItem
                  task={item}
                  onOpen={(target) => {
                    returnFocus.current = target
                    setSelected(item)
                  }}
                />
              </li>
            ))}
          </ul>
        ) : (
          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 2xl:grid-cols-3">
            {tasks.map((item) => (
              <article key={item.id} className="min-w-0 rounded-xl bg-card">
                <Button
                  type="button"
                  variant="media"
                  aria-label={`查看作品：${imageToolTitle(item)}`}
                  className="block h-auto w-full overflow-hidden rounded-xl p-0"
                  pressScale={1}
                  onClick={(event) => {
                    returnFocus.current = event.currentTarget
                    setSelected(item)
                  }}
                >
                  {item.result ? (
                    <img
                      src={item.result.url}
                      alt={imageToolTitle(item)}
                      loading="lazy"
                      className="aspect-[4/3] w-full object-contain"
                    />
                  ) : imageToolTaskActive(item) ? (
                    <ImageGeneration
                      status={item.status === 'saving' ? 'refining' : 'generating'}
                      label={imageToolStatus[item.status]}
                      size="fluid"
                      aspectRatio="4 / 3"
                      resolution=""
                      interactive={false}
                      showStatus={false}
                    />
                  ) : (
                    <div className="grid aspect-[4/3] place-items-center bg-surface-raised p-5">
                      <p className="max-h-full overflow-y-auto text-sm leading-6 break-words whitespace-pre-wrap text-error">
                        {item.errorCode
                          ? apiErrorMessage(item.errorCode)
                          : imageToolStatus[item.status]}
                      </p>
                    </div>
                  )}
                </Button>
                {item.productSet && (
                  <div className="flex items-center justify-between px-3 py-2 text-soft">
                    <span>{productShotLabel(item.productSet.shot)}</span>
                    <span>
                      {item.productSet.index}/{item.productSet.total}
                    </span>
                  </div>
                )}
                {renderActions?.(item, tasks)}
              </article>
            ))}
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
      </div>
      {selectedBatch && (
        <ProductHistoryDetail
          key={selectedBatch.id}
          initialBatch={selectedBatch}
          userId={userId}
          scopeId={scopeId}
          writable={writable}
          reuseDisabled={reuseDisabled}
          models={models}
          onClose={() => setSelectedBatch(null)}
          onReturnFocus={() => returnFocus.current?.focus()}
          onUsePrompt={onUsePrompt}
          onReference={onReference}
          onReuse={onReuse}
        />
      )}
      {task && (
        <CreationDetail
          key={task.id}
          task={task}
          model={models.find((item) => item.id === task.modelId)}
          onClose={() => setSelected(null)}
          onUsePrompt={onUsePrompt}
          onReference={onReference}
          writable={writable}
          onReturnFocus={() => returnFocus.current?.focus()}
          userId={userId}
          scopeId={scopeId}
          onReuse={onReuse}
          reuseDisabled={reuseDisabled}
        />
      )}
    </section>
  )
}
