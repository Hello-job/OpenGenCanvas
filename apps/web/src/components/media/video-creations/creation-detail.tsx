import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { Link } from '@tanstack/react-router'
import { ContinuationExport } from './continuation-export'
import { continuationInstruction } from '@/lib/video-tool/workflows'
import { useState } from 'react'
import { Download, Video, VideoIcon, X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { billingLabel } from '@opengencanvas/client/lib/credits/execution'
import {
  imageToolStatus as mediaTaskStatus,
  imageToolTaskActive,
} from '@/lib/image-tool/generation'
import { mediaTaskActionLabel } from '@/lib/media/task-actions'
import { apiErrorMessage } from '@opengencanvas/client/services/api/auth'
import { readImageToolAsset as readVideoToolAsset } from '@/lib/image-tool/services/image-tool'
import { useVideoToolDetail } from '@/lib/video-tool/hooks/use-video-tool-detail'
import type { components } from '@opengencanvas/contracts'
import type { VideoToolTask, VideoToolReuse } from '@/types/video-tool'
import { parameterLabel, type ModelTemplate } from '@opengencanvas/client/lib/models/parameters'

export function CreationDetail({
  task: initialTask,
  onClose,
  onUsePrompt,
  onReference,
  writable,
  taskWritable = writable,
  onReturnFocus,
  model,
  userId,
  scopeId,
  onReuse,
  reuseDisabled,
}: {
  task: VideoToolTask
  onClose: () => void
  onUsePrompt: (value: string) => void
  onReference: (asset: components['schemas']['VideoAsset']) => void
  writable: boolean
  taskWritable?: boolean
  onReturnFocus: () => void
  model?: ModelTemplate
  userId: string
  scopeId: string
  onReuse: (input: VideoToolReuse) => void
  reuseDisabled: boolean
}) {
  const detail = useVideoToolDetail(userId, scopeId, initialTask, onReuse, onClose)
  const task = detail.task
  const status = task.mediaAction
    ? mediaTaskActionLabel(task.mediaAction)
    : mediaTaskStatus[task.status]
  const [error, setError] = useState('')
  const [downloading, setDownloading] = useState(false)
  async function download() {
    if (!task.result || downloading) return
    setDownloading(true)
    setError('')
    try {
      const url = URL.createObjectURL(await readVideoToolAsset(task.result.url))
      const anchor = document.createElement('a')
      anchor.href = url
      const extension = 'mp4'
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
          <div className="relative flex min-h-48 flex-1 items-center justify-center bg-background p-4">
            {task.result ? (
              // Generated videos have no caption track in the asset contract; do not invent captions.
              // oxlint-disable-next-line jsx-a11y/media-has-caption
              <video
                src={task.result.url}
                controls
                playsInline
                preload="metadata"
                aria-label={task.prompt}
                className="max-h-full max-w-full object-contain"
              />
            ) : imageToolTaskActive(task) ? (
              <Spinner aria-label={status} />
            ) : (
              <Video aria-label={status} className="size-12 text-muted-foreground" />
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
              <ModelIcon model={{ ...model, name: task.modelName, kind: 'video' }} />
              {task.modelName}
            </span>
            <span className="text-muted-foreground">{status}</span>
            <p className="leading-6 break-words whitespace-pre-wrap">{task.prompt}</p>
            <dl className="space-y-2 text-soft">
              {Object.entries(task.parameters).map(([key, value]) => {
                const field = model?.fields.find((field) => field.key === key)
                const label =
                  field &&
                  (typeof value === 'string' ||
                    typeof value === 'number' ||
                    typeof value === 'boolean')
                    ? parameterLabel(field, value)
                    : String(value)
                return (
                  <div key={key} className="flex justify-between gap-4">
                    <dt>{field?.label ?? key}</dt>
                    <dd className="text-right break-all">{label}</dd>
                  </div>
                )
              })}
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
              {task.retake ? (
                <Link
                  to="/tools/video-generator"
                  search={{ scopeId, workflow: 'retake', job: task.id }}
                  className="inline-flex min-h-10 items-center rounded-lg bg-secondary px-4"
                >
                  查看重拍任务
                </Link>
              ) : (
                <Button
                  variant="secondary"
                  disabled={!writable || reuseDisabled || !!detail.action || !!detail.readError}
                  onClick={() => void detail.reuse()}
                >
                  {detail.action === 'reuse' && <Spinner aria-hidden />}
                  复用设置
                </Button>
              )}
              <Button
                variant="secondary"
                disabled={!writable || !!detail.action}
                onClick={() => {
                  onUsePrompt(task.prompt)
                  onClose()
                }}
              >
                使用提示词
              </Button>
              {task.canCancel && (
                <Button
                  variant="secondary"
                  disabled={!taskWritable || !!detail.action || !!detail.readError}
                  onClick={() => void detail.changeTask('cancel')}
                >
                  {detail.action === 'cancel' && <Spinner aria-hidden />}
                  取消任务
                </Button>
              )}
              {task.canRecover && (
                <Button
                  variant="secondary"
                  disabled={!taskWritable || !!detail.action || !!detail.readError}
                  onClick={() => void detail.changeTask('recover')}
                >
                  {detail.action === 'recover' && <Spinner aria-hidden />}
                  回查原任务
                </Button>
              )}
              {task.result && (
                <>
                  <IconButton
                    aria-label="作为参考视频"
                    disabled={!writable || reuseDisabled || !!detail.action}
                    onClick={() => {
                      if (task.result) onReference(task.result)
                      onClose()
                    }}
                  >
                    <VideoIcon />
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
                    {task.prompt.startsWith(continuationInstruction)
                      ? '下载续片'
                      : task.retake
                        ? '下载重拍片段'
                        : '下载作品'}
                  </Button>
                  {task.prompt.startsWith(continuationInstruction) &&
                    !!task.inputVideoAssetIds?.length && (
                      <ContinuationExport
                        key={task.id}
                        scopeId={scopeId}
                        task={task}
                        disabled={!writable}
                      />
                    )}
                </>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
