import { mediaTaskActionLabel } from '@/lib/media/task-actions'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { Link } from '@tanstack/react-router'
import { isRegionEditPrompt, regionInstructions } from '@/lib/image-tool/edit-regions'
import { AddImageIcon } from '@opengencanvas/ui/components/icons/product-icons'
import { imageToolUserPrompt, imageToolTitle } from '@/lib/image-tool/styles'
import { useState, type ReactNode } from 'react'
import { Download, Image, RotateCcw, X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { billingLabel } from '@opengencanvas/client/lib/credits/execution'
import { imageToolStatus, imageToolTaskActive } from '@/lib/image-tool/generation'
import { apiErrorMessage } from '@opengencanvas/client/services/api/auth'
import { readImageToolAsset } from '@/lib/image-tool/services/image-tool'
import { useImageToolDetail } from '@/lib/image-tool/hooks/use-image-tool-detail'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type { ImageToolTask, ImageToolReuse } from '@opengencanvas/client/types/image-tool'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'

export function CreationDetail({
  task: initialTask,
  regionEdit = false,
  regenerate,
  onClose,
  onUsePrompt,
  onReference,
  writable,
  onReturnFocus,
  model,
  userId,
  scopeId,
  onReuse,
  reuseDisabled,
}: {
  task: ImageToolTask
  regionEdit?: boolean
  regenerate?: ReactNode
  onClose: () => void
  onUsePrompt: (value: string) => void
  onReference: (asset: ImageAsset) => void
  writable: boolean
  onReturnFocus: () => void
  model?: ModelTemplate
  userId: string
  scopeId: string
  onReuse: (input: ImageToolReuse) => void
  reuseDisabled: boolean
}) {
  const detail = useImageToolDetail(userId, scopeId, initialTask, onReuse, onClose)
  const task = detail.task
  const status = task.mediaAction
    ? mediaTaskActionLabel(task.mediaAction)
    : imageToolStatus[task.status]
  const originalPrompt = task.userPrompt ?? task.prompt
  const regionTask = isRegionEditPrompt(originalPrompt)
  const description = regionTask ? regionInstructions(originalPrompt) : imageToolUserPrompt(task)
  const [error, setError] = useState('')
  const [downloading, setDownloading] = useState(false)
  async function download() {
    if (!task.result || downloading) return
    setDownloading(true)
    setError('')
    try {
      const url = URL.createObjectURL(await readImageToolAsset(task.result.url))
      const anchor = document.createElement('a')
      anchor.href = url
      const extension = task.result.contentType.split('/')[1].replace('jpeg', 'jpg')
      anchor.download = `OpenGenCanvas-${task.id}.${extension}`
      anchor.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '下载失败')
    } finally {
      setDownloading(false)
    }
  }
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
          className="fixed inset-x-3 inset-y-5 z-50 mx-auto flex max-w-7xl flex-col overflow-hidden rounded-[var(--radius-dialog)] border border-border bg-popover text-sm text-foreground md:flex-row"
        >
          <div className="relative flex min-h-0 flex-1 items-center justify-center bg-background p-4">
            {task.result ? (
              <img
                src={task.result.url}
                alt={imageToolTitle(task)}
                className="max-h-full max-w-full object-contain"
              />
            ) : imageToolTaskActive(task) ? (
              <Spinner aria-label={status} />
            ) : (
              <Image aria-label={status} className="size-12 text-muted-foreground" />
            )}
          </div>
          <div className="flex max-h-[45vh] w-full flex-col gap-5 overflow-y-auto p-5 md:max-h-full md:w-80">
            <div className="flex items-center justify-between">
              <Dialog.Title>作品</Dialog.Title>
              <Dialog.Close asChild>
                <IconButton aria-label="关闭作品详情">
                  <X />
                </IconButton>
              </Dialog.Close>
            </div>
            <span className="flex items-center gap-2">
              <ModelIcon model={{ ...model, name: task.modelName, kind: 'image' }} />
              {task.modelName}
            </span>
            <span className="text-muted-foreground">{status}</span>
            <p className="leading-6 break-words whitespace-pre-wrap">{description}</p>
            {task.style && (
              <details className="text-soft">
                <summary className="cursor-pointer py-2">{task.style.name}</summary>
                <p className="mt-2 leading-6 break-words whitespace-pre-wrap">{task.prompt}</p>
              </details>
            )}
            <dl className="space-y-2 text-soft">
              {Object.entries(task.parameters).map(([key, value]) => (
                <div key={key} className="flex justify-between gap-4">
                  <dt>{model?.fields.find((field) => field.key === key)?.label ?? key}</dt>
                  <dd className="text-right break-all">{String(value)}</dd>
                </div>
              ))}
            </dl>
            {task.billing && (
              <span className="text-muted-foreground">{billingLabel(task.billing)}</span>
            )}
            {task.errorCode && task.errorCode !== 'generation_cancelled' && (
              <FormError>{apiErrorMessage(task.errorCode)}</FormError>
            )}
            <FormError>{detail.readError || detail.error}</FormError>
            <FormError>{error}</FormError>
            <div className="mt-auto flex flex-wrap gap-2">
              {!regionEdit && regionTask && (
                <Link
                  to="/ai-tools"
                  search={{ scopeId, tool: 'studio', job: task.id }}
                  className="inline-flex min-h-8 items-center rounded-lg bg-secondary px-3"
                >
                  打开智能改图
                </Link>
              )}
              <Button
                variant="secondary"
                disabled={!writable || reuseDisabled || !!detail.action || !!detail.readError}
                onClick={() => void detail.run('reuse')}
              >
                {detail.action === 'reuse' && <Spinner aria-hidden />}
                {regionEdit ? '重新编辑' : '复用设置'}
              </Button>
              {task.status === 'succeeded' && !detail.readError && !detail.action && regenerate}
              <Button
                variant="secondary"
                disabled={!writable || !!detail.action}
                onClick={() => {
                  onUsePrompt(regionEdit ? originalPrompt : description)
                  onClose()
                }}
              >
                使用提示词
              </Button>
              {task.canCancel && (
                <Button
                  variant="secondary"
                  disabled={!writable || !!detail.action || !!detail.readError}
                  onClick={() => void detail.run('cancel')}
                >
                  {detail.action === 'cancel' && <Spinner aria-hidden />}
                  取消任务
                </Button>
              )}
              {(task.canReconcile || task.status === 'uncertain') && (
                <Button
                  variant="secondary"
                  title={task.canReconcile ? undefined : '上游未返回可查询的任务编号'}
                  disabled={
                    !writable || !task.canReconcile || !!detail.action || !!detail.readError
                  }
                  onClick={() => void detail.run('reconcile')}
                >
                  {detail.action === 'reconcile' ? (
                    <Spinner aria-hidden />
                  ) : (
                    <RotateCcw className="size-3.5" />
                  )}
                  核对任务
                </Button>
              )}
              {task.result && (
                <>
                  <IconButton
                    aria-label="作为参考图"
                    disabled={!writable || reuseDisabled || !!detail.action}
                    onClick={() => {
                      if (task.result) onReference(task.result)
                      onClose()
                    }}
                  >
                    <AddImageIcon />
                  </IconButton>
                  <Button
                    variant="secondary"
                    disabled={downloading}
                    onClick={() => void download()}
                  >
                    {downloading ? (
                      <Spinner aria-hidden />
                    ) : (
                      <Download aria-hidden className="size-3.5" />
                    )}
                    下载作品
                  </Button>
                </>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
