import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useState } from 'react'
import {
  AudioLines,
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Copy,
  Download,
  Image,
  SquarePlus,
  X,
} from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button, ButtonLink } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import { taskErrorMessage, taskLabel } from '@/pages/canvas/editor/image/generation'
import { billingLabel } from '@opengencanvas/client/lib/credits/execution'
import type { ImageTask } from '@opengencanvas/client/types/image-generation'

export function GenerationHistoryDetail({
  task,
  tasks,
  writable,
  busy,
  onSelect,
  onRestore,
  onReturnFocus,
}: {
  task?: ImageTask
  tasks: ImageTask[]
  writable: boolean
  busy: boolean
  onSelect: (id: string | null) => void
  onRestore: (task: ImageTask) => Promise<void>
  onReturnFocus: () => void
}) {
  const index = tasks.findIndex((item) => item.id === task?.id)
  return (
    <Dialog.Root open={!!task} onOpenChange={(next) => !next && !busy && onSelect(null)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[82] bg-black/65" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-3 inset-y-4 z-[83] flex flex-col overflow-hidden rounded-[var(--radius-dialog)] border border-border bg-inset text-foreground md:inset-x-[2vw] md:flex-row"
          onCloseAutoFocus={(event) => {
            // This dialog has no trigger: return focus to the asset, not the canvas toolbar.
            event.preventDefault()
            onReturnFocus()
          }}
        >
          {task && (
            <TaskDetail
              key={task.id}
              task={task}
              writable={writable}
              busy={busy}
              onRestore={onRestore}
            >
              {tasks.length > 1 && (
                <div className="pointer-events-none absolute inset-x-3 top-1/2 flex -translate-y-1/2 justify-between">
                  <IconButton
                    aria-label="上一个资产"
                    disabled={busy || index <= 0}
                    onClick={() => onSelect(tasks[index - 1].id)}
                    className="pointer-events-auto size-10 rounded-full bg-black/45 text-white hover:bg-black/65"
                  >
                    <ChevronLeft />
                  </IconButton>
                  <IconButton
                    aria-label="下一个资产"
                    disabled={busy || index >= tasks.length - 1}
                    onClick={() => onSelect(tasks[index + 1].id)}
                    className="pointer-events-auto size-10 rounded-full bg-black/45 text-white hover:bg-black/65"
                  >
                    <ChevronRight />
                  </IconButton>
                </div>
              )}
            </TaskDetail>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function TaskDetail({
  task,
  writable,
  busy,
  onRestore,
  children,
}: {
  task: ImageTask
  writable: boolean
  busy: boolean
  onRestore: (task: ImageTask) => Promise<void>
  children: React.ReactNode
}) {
  const editor = useCanvasEditor()
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState('')
  const [failed, setFailed] = useState(false)
  const kind = task.kind ?? 'image'
  const Icon = kind === 'audio' ? AudioLines : kind === 'video' ? Clapperboard : Image
  const model = editor.read().catalog.find((item) => item.id === task.modelId)
  const references = [
    ...new Map(
      editor.read().nodes.flatMap((node) => {
        const asset = node.data.result
        return asset && task.inputAssetIds.includes(asset.id) ? [[asset.id, asset] as const] : []
      }),
    ).values(),
  ]

  async function copy() {
    try {
      await navigator.clipboard.writeText(task.prompt)
      setCopied(true)
      setCopyError('')
    } catch {
      setCopyError('复制失败，请重试')
    }
  }

  return (
    <>
      <div className="relative flex min-h-0 min-w-0 flex-1 items-center justify-center bg-surface-dim max-md:min-h-[32vh]">
        {task.result && !failed ? (
          kind === 'image' ? (
            <img
              src={task.result.url}
              alt={task.prompt}
              onError={() => setFailed(true)}
              className="size-full object-contain"
            />
          ) : kind === 'video' ? (
            // oxlint-disable-next-line jsx-a11y/media-has-caption -- The task prompt is available beside this generated video; no caption track is supplied by the media API.
            <video
              controls
              preload="metadata"
              src={task.result.url}
              onError={() => setFailed(true)}
              className="max-h-full max-w-full"
              aria-label="生成视频"
            />
          ) : (
            <div className="flex w-full max-w-md flex-col items-center gap-6 px-8">
              <AudioLines aria-hidden className="size-12 text-muted-foreground" />
              {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- The generated audio prompt is available in the adjacent detail panel. */}
              <audio
                controls
                preload="metadata"
                src={task.result.url}
                onError={() => setFailed(true)}
                className="w-full"
                aria-label="生成音频"
              />
            </div>
          )
        ) : (
          <div className="flex flex-col items-center gap-3 text-muted-foreground">
            <Icon aria-hidden className="size-12" />
            {failed && <Alert>素材加载失败</Alert>}
          </div>
        )}
        {children}
      </div>
      <aside className="flex min-h-0 shrink-0 flex-col border-border bg-inset max-md:max-h-[55vh] max-md:border-t md:w-80 md:border-l lg:w-[360px]">
        <header className="flex shrink-0 items-center justify-between gap-3 px-5 pt-4 pb-3">
          <Dialog.Title className="font-medium">
            {{ image: '图片', video: '视频', audio: '音频' }[kind]}
          </Dialog.Title>
          <Dialog.Close asChild>
            <IconButton aria-label="关闭资产详情" disabled={busy} className="size-8">
              <X />
            </IconButton>
          </Dialog.Close>
        </header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-3">
          <dl className="space-y-4">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">创建于</dt>
              <dd className="text-right tabular-nums">
                {new Date(task.createdAt).toLocaleString('zh-CN', {
                  year: 'numeric',
                  month: '2-digit',
                  day: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: false,
                })}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">状态</dt>
              <dd>{taskLabel(task)}</dd>
            </div>
            {task.billing && (
              <div className="flex justify-between gap-3">
                <dt className="shrink-0 text-muted-foreground">计费</dt>
                <dd className="text-right">{billingLabel(task.billing)}</dd>
              </div>
            )}
          </dl>
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-normal text-muted-foreground">生成信息</h3>
              <IconButton
                aria-label={copied ? '已复制提示词' : '复制提示词'}
                onClick={() => void copy()}
                className="size-8"
              >
                {copied ? <Check /> : <Copy />}
              </IconButton>
            </div>
            <p className="leading-6 wrap-anywhere whitespace-pre-wrap">{task.prompt}</p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              <span className="inline-flex max-w-full items-center gap-1.5 rounded-[var(--radius-control)] bg-contrast/[0.06] px-2 py-1 text-muted-foreground">
                <ModelIcon model={{ ...model, name: task.modelName, kind }} />
                <span className="truncate">{task.modelName}</span>
              </span>
              {Object.entries(task.parameters).map(([key, value]) => (
                <Tooltip
                  key={key}
                  content={model?.fields.find((field) => field.key === key)?.label ?? key}
                >
                  <span
                    className="max-w-full rounded-[var(--radius-control)] bg-contrast/[0.06] px-2 py-1 break-all text-muted-foreground"
                    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Parameter chips expose field names through keyboard-accessible tooltips.
                    tabIndex={0}
                  >
                    {String(value)}
                  </span>
                </Tooltip>
              ))}
            </div>
          </section>
          {references.length > 0 && (
            <section>
              <h3 className="mb-3 text-sm font-normal text-muted-foreground">参考</h3>
              <div className="flex flex-wrap gap-2">
                {references.map((asset) => (
                  <img
                    key={asset.id}
                    src={asset.url}
                    alt="参考图片"
                    className="size-12 rounded-lg object-cover"
                  />
                ))}
              </div>
            </section>
          )}
          <FormError>{copyError}</FormError>
          {(task.errorCode || task.status === 'uncertain') && (
            <Alert>{taskErrorMessage(task)}</Alert>
          )}
        </div>
        <footer className="flex shrink-0 gap-2 p-4">
          <Button
            variant="secondary"
            disabled={!writable || busy}
            onClick={() => void onRestore(task)}
            className="min-w-0 flex-1 gap-2"
          >
            <SquarePlus className="size-3.5" />
            添加到画布
          </Button>
          {task.result && (
            <Tooltip content="下载素材">
              <ButtonLink
                variant="secondary"
                size="icon"
                aria-label="下载素材"
                href={`${task.result.url}?download=1`}
                download
                className="size-10 shrink-0"
              >
                <Download className="size-3.5" />
              </ButtonLink>
            </Tooltip>
          )}
        </footer>
      </aside>
    </>
  )
}
