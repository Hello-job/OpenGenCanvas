import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Image, X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import {
  productBatchTitle,
  productBatchProgress,
  productHistoryTime,
} from '@/lib/product-set/history'
import { productShotLabel } from '@opengencanvas/client/lib/product-set/tools'
import { imageToolTaskActive, imageToolStatus } from '@/lib/image-tool/generation'
import { getProductHistoryItem, getImageToolInput } from '@/lib/image-tool/services/image-tool'
import { CreationDetail } from '@/components/media/image-creations/creation-detail'
import { DetailDownload } from './detail-download'
import type {
  ImageToolTask,
  ImageToolReuse,
  ProductHistoryBatch,
} from '@opengencanvas/client/types/image-tool'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'

export function ProductHistoryDetail({
  initialBatch,
  userId,
  scopeId,
  writable,
  reuseDisabled,
  models,
  onClose,
  onReturnFocus,
  onReuse,
  onUsePrompt,
  onReference,
}: {
  initialBatch: ProductHistoryBatch
  userId: string
  scopeId: string
  writable: boolean
  reuseDisabled: boolean
  models: ModelTemplate[]
  onClose: () => void
  onReturnFocus: () => void
  onReuse: (input: ImageToolReuse) => void
  onUsePrompt: (prompt: string) => void
  onReference: (asset: ImageAsset) => void
}) {
  const query = useQuery({
    queryKey: ['image-tool', userId, scopeId, 'batch', initialBatch.id],
    queryFn: ({ signal }) => getProductHistoryItem(scopeId, initialBatch.id, signal),
    initialData: initialBatch,
    retry: false,
    refetchOnMount: 'always',
    refetchInterval: (state) => (state.state.data?.tasks.some(imageToolTaskActive) ? 2000 : 15000),
  })
  const batch = query.data
  const [selected, setSelected] = useState<ImageToolTask | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const controller = useRef<AbortController | null>(null)
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  async function reuse() {
    if (controller.current || !batch.tasks[0] || query.isError) return
    const request = new AbortController()
    controller.current = request
    setBusy(true)
    setError('')
    try {
      const input = await getImageToolInput(scopeId, batch.tasks[0].id, request.signal)
      if (!request.signal.aborted) {
        onReuse(input)
        onClose()
      }
    } catch (cause) {
      if (!request.signal.aborted) setError(cause instanceof Error ? cause.message : '读取失败')
    } finally {
      if (!request.signal.aborted) setBusy(false)
      controller.current = null
    }
  }
  const first = batch.tasks[0]
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            onReturnFocus()
          }}
          className="fixed inset-x-3 inset-y-5 z-50 mx-auto flex max-w-7xl flex-col overflow-hidden rounded-[var(--radius-dialog)] border border-border bg-popover text-sm text-foreground"
        >
          <div className="flex flex-wrap items-center gap-3 border-b border-border p-4">
            <Dialog.Title className="min-w-0 flex-1 truncate">
              {productBatchTitle(batch)}
            </Dialog.Title>
            <Dialog.Close asChild>
              <IconButton aria-label="关闭整组详情">
                <X />
              </IconButton>
            </Dialog.Close>
            <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 text-soft">
              <time dateTime={batch.createdAt}>
                {productHistoryTime.format(new Date(batch.createdAt))}
              </time>
              <span>#{batch.id.slice(-6)}</span>
              <span>{productBatchProgress(batch).label}</span>
              <Button
                variant="secondary"
                size="sm"
                className="ml-auto"
                disabled={!writable || reuseDisabled || busy || query.isError || !first}
                onClick={() => void reuse()}
              >
                {busy && <Spinner aria-hidden />}复用整组
              </Button>
              {first && !query.isError && <DetailDownload task={first} tasks={batch.tasks} />}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <FormError>{query.error?.message || error}</FormError>
            {query.isError && (
              <Button variant="ghost" onClick={() => void query.refetch()}>
                重新读取
              </Button>
            )}
            <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {batch.tasks.map((task) => (
                <Button
                  key={task.id}
                  variant="ghost"
                  pressScale={1}
                  aria-label={`查看组内图片：${task.productSet?.index} ${productShotLabel(task.productSet?.shot ?? '')}`}
                  disabled={query.isError}
                  className="block h-auto overflow-hidden rounded-xl bg-surface-dim p-0"
                  onClick={(event) => {
                    returnFocus.current = event.currentTarget
                    setSelected(task)
                  }}
                >
                  <span className="grid aspect-[4/3] place-items-center overflow-hidden bg-background">
                    {task.result ? (
                      <img src={task.result.url} alt="" className="size-full object-contain" />
                    ) : imageToolTaskActive(task) ? (
                      <Spinner aria-label={imageToolStatus[task.status]} />
                    ) : (
                      <Image
                        aria-label={imageToolStatus[task.status]}
                        className="size-12 text-muted-foreground"
                      />
                    )}
                  </span>
                  <span className="flex flex-wrap justify-between gap-2 px-3 py-2 text-soft">
                    <span>
                      {task.productSet?.index}. {productShotLabel(task.productSet?.shot ?? '')}
                    </span>
                    <span>{imageToolStatus[task.status]}</span>
                  </span>
                </Button>
              ))}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
      {selected && (
        <CreationDetail
          key={selected.id}
          task={batch.tasks.find((task) => task.id === selected.id) ?? selected}
          model={models.find((model) => model.id === selected.modelId)}
          userId={userId}
          scopeId={scopeId}
          writable={writable && !query.isError}
          reuseDisabled={reuseDisabled || busy || query.isError}
          onClose={() => setSelected(null)}
          onReturnFocus={() => returnFocus.current?.focus()}
          onReuse={(input) => {
            onReuse(input)
            onClose()
          }}
          onUsePrompt={(prompt) => {
            onUsePrompt(prompt)
            onClose()
          }}
          onReference={(asset) => {
            onReference(asset)
            onClose()
          }}
        />
      )}
    </Dialog.Root>
  )
}
