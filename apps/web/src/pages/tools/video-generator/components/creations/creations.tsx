import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useDeferredValue, useRef } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Video } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { ImageGeneration } from '@/components/ui/beui/image-generation'
import { listVideoToolTasks } from '@/lib/video-tool/services/video-tool'
import { apiErrorMessage } from '@opengencanvas/client/services/api/auth'
import {
  imageToolStatus as mediaTaskStatus,
  imageToolTaskActive,
} from '@/lib/image-tool/generation'
import { CreationDetail } from '@/components/media/video-creations/creation-detail'
import type { CreationLayout } from '@/components/platform/creation-toolbar'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { components } from '@opengencanvas/contracts'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import type { VideoToolReuse, VideoToolTask } from '@/types/video-tool'

export function VideoToolCreations({
  selected,
  onSelect,
  userId,
  scopeId,
  writable,
  taskWritable,
  onUsePrompt,
  onReference,
  models,
  onReuse,
  reuseDisabled,
  status,
  search,
  layout,
  size,
  showInfo,
}: {
  selected: VideoToolTask | null
  onSelect: (task: VideoToolTask | null) => void
  userId: string
  scopeId: string
  writable: boolean
  taskWritable: boolean
  onUsePrompt: (value: string) => void
  onReference: (asset: components['schemas']['VideoAsset']) => void
  models: ModelTemplate[]
  onReuse: (input: VideoToolReuse) => void
  reuseDisabled: boolean
  status: string
  search: string
  layout: CreationLayout
  size: number
  showInfo: boolean
}) {
  const deferredSearch = useDeferredValue(search)
  const returnFocus = useRef<HTMLElement | null>(null)
  const query = useInfiniteQuery({
    queryKey: ['video-tool', userId, scopeId, 'tasks', status, deferredSearch],
    queryFn: ({ pageParam, signal }) =>
      listVideoToolTasks(scopeId, pageParam, status, deferredSearch, signal),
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
  return (
    <section aria-label="作品" className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        <FormError>{query.error?.message}</FormError>
        {query.isError && (
          <Button variant="ghost" onClick={() => void query.refetch()}>
            重新读取作品
          </Button>
        )}
        {query.isPending ? (
          <div className="grid min-h-80 place-items-center">
            <Spinner aria-label="读取作品中" />
          </div>
        ) : query.isError && !tasks.length ? null : !tasks.length ? (
          <div className="grid min-h-60 place-items-center">
            <Video aria-label="暂无作品" className="size-12 text-muted-foreground" />
          </div>
        ) : layout === 'rows' ? (
          <ul aria-label="生成历史" className="divide-y divide-contrast/[0.06]">
            {tasks.map((item) => (
              <li key={item.id}>
                <VideoCreationListItem
                  task={item}
                  size={size}
                  showInfo={showInfo}
                  onOpen={(target) => {
                    returnFocus.current = target
                    onSelect(item)
                  }}
                />
              </li>
            ))}
          </ul>
        ) : (
          <div
            className={cn(
              'grid items-start gap-x-4 gap-y-6',
              [
                'grid-cols-2 xl:grid-cols-4 2xl:grid-cols-5',
                'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4',
                'grid-cols-1 xl:grid-cols-2',
              ][size],
            )}
          >
            {tasks.map((item) => (
              <article key={item.id} className="min-w-0">
                <Button
                  type="button"
                  variant="media"
                  aria-label={`查看作品：${item.prompt}`}
                  className="block h-auto w-full overflow-hidden rounded-xl p-0"
                  pressScale={1}
                  onClick={(event) => {
                    returnFocus.current = event.currentTarget
                    onSelect(item)
                  }}
                >
                  {item.result ? (
                    <video
                      src={item.result.url}
                      aria-label={item.prompt}
                      muted
                      playsInline
                      preload="metadata"
                      className={cn(
                        'w-full bg-field object-contain',
                        layout === 'square' && 'aspect-square',
                      )}
                      style={
                        layout === 'original'
                          ? { aspectRatio: `${item.result.width} / ${item.result.height}` }
                          : undefined
                      }
                    />
                  ) : imageToolTaskActive(item) ? (
                    <ImageGeneration
                      status={item.status === 'saving' ? 'refining' : 'generating'}
                      label={mediaTaskStatus[item.status]}
                      size="fluid"
                      aspectRatio={layout === 'square' ? '1 / 1' : '16 / 9'}
                      resolution=""
                      interactive={false}
                      showStatus={false}
                    />
                  ) : (
                    <div
                      className={cn(
                        'grid place-items-center bg-surface-raised p-5',
                        layout === 'square' ? 'aspect-square' : 'aspect-video',
                      )}
                    >
                      <p className="max-h-full overflow-y-auto text-sm leading-6 break-words whitespace-pre-wrap text-error">
                        {item.errorCode
                          ? apiErrorMessage(item.errorCode)
                          : mediaTaskStatus[item.status]}
                      </p>
                    </div>
                  )}
                </Button>
                {showInfo && (
                  <div className="mt-2 flex min-w-0 items-start justify-between gap-3 text-soft">
                    <span className="min-w-0 truncate">{item.prompt}</span>
                    <span className="shrink-0">{mediaTaskStatus[item.status]}</span>
                  </div>
                )}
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
      {task && (
        <CreationDetail
          key={task.id}
          task={task}
          model={models.find((item) => item.id === task.modelId)}
          onClose={() => onSelect(null)}
          onUsePrompt={onUsePrompt}
          onReference={onReference}
          writable={writable}
          taskWritable={taskWritable}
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

function VideoCreationListItem({
  task,
  onOpen,
  size,
  showInfo,
}: {
  task: VideoToolTask
  size: number
  showInfo: boolean
  onOpen: (target: HTMLButtonElement) => void
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      pressScale={1}
      aria-label={`查看作品：${task.prompt}`}
      className="flex h-auto w-full gap-4 rounded-none px-0 py-3 text-left"
      onClick={(event) => onOpen(event.currentTarget)}
    >
      <div
        className={cn(
          'grid shrink-0 place-items-center overflow-hidden rounded-lg bg-surface',
          ['h-14 w-24', 'h-20 w-36', 'h-28 w-48'][size],
        )}
      >
        {task.result ? (
          <video
            src={task.result.url}
            muted
            playsInline
            preload="metadata"
            aria-label="视频缩略图"
            className="size-full object-contain"
          />
        ) : (
          <Video className="size-3.5 text-muted-foreground" />
        )}
      </div>
      {showInfo && (
        <>
          <div className="min-w-0 flex-1">
            <p className="truncate font-normal">{task.prompt}</p>
            {task.errorCode ? (
              <p className="mt-1 truncate text-error">{apiErrorMessage(task.errorCode)}</p>
            ) : (
              <span className="text-muted-foreground">{mediaTaskStatus[task.status]}</span>
            )}
            <time dateTime={task.createdAt} className="mt-1 block text-muted-foreground sm:hidden">
              {new Date(task.createdAt).toLocaleString()}
            </time>
          </div>
          <time
            dateTime={task.createdAt}
            className="hidden shrink-0 font-normal text-muted-foreground sm:block"
          >
            {new Date(task.createdAt).toLocaleString()}
          </time>
        </>
      )}
    </Button>
  )
}
