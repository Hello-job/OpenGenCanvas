import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { Image, CircleAlert } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  productBatchTitle,
  productBatchProgress,
  productHistoryTime,
} from '@/lib/product-set/history'
import { imageToolTaskActive } from '@/lib/image-tool/generation'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { ProductHistoryBatch } from '@opengencanvas/client/types/image-tool'

export function ProductHistoryCard({
  batch,
  layout,
  onOpen,
}: {
  batch: ProductHistoryBatch
  layout: 'grid' | 'list'
  onOpen: (target: HTMLButtonElement) => void
}) {
  const progress = productBatchProgress(batch)
  return (
    <Button
      variant="media"
      aria-label={`查看整组：${productBatchTitle(batch)}`}
      pressScale={1}
      onClick={(event) => onOpen(event.currentTarget)}
      className={cn(
        'h-auto w-full min-w-0 overflow-hidden rounded-xl p-0 text-left',
        layout === 'list' ? 'flex justify-start gap-3 p-3' : 'block',
      )}
    >
      <span
        className={cn(
          'grid shrink-0 gap-0.5 overflow-hidden bg-panel',
          batch.tasks.length === 1
            ? 'grid-cols-1 grid-rows-1'
            : batch.tasks.length === 2
              ? 'grid-cols-2 grid-rows-1'
              : 'grid-cols-2 grid-rows-2',
          layout === 'list' ? 'size-16 rounded-lg' : 'aspect-[4/3] w-full',
        )}
      >
        {batch.tasks.slice(0, 4).map((task) => (
          <span
            key={task.id}
            className="grid min-h-0 place-items-center overflow-hidden bg-surface-raised"
          >
            {task.result ? (
              <img
                src={task.result.url}
                alt=""
                loading="lazy"
                className="size-full object-contain"
              />
            ) : imageToolTaskActive(task) ? (
              <Spinner aria-hidden />
            ) : (
              <CircleAlert aria-hidden className="size-3.5 text-error" />
            )}
          </span>
        ))}
        {!batch.tasks.length && <Image aria-hidden className="size-12 text-muted-foreground" />}
      </span>
      <span className={cn('block min-w-0 flex-1 space-y-2', layout === 'grid' && 'p-3')}>
        <span className="block truncate font-medium text-foreground">
          {productBatchTitle(batch)}
        </span>
        <span className="block whitespace-normal text-soft">{progress.label}</span>
        <span className="flex flex-wrap justify-between gap-2 text-muted-foreground tabular-nums">
          <time dateTime={batch.createdAt}>
            {productHistoryTime.format(new Date(batch.createdAt))}
          </time>
          <span>#{batch.id.slice(-6)}</span>
        </span>
      </span>
    </Button>
  )
}
