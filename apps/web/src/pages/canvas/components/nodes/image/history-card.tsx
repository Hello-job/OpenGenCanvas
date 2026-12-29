import { CanvasPreviewImage } from '@/pages/canvas/components/canvas-preview-image'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { AudioLines, Clapperboard, Download, Image, SquarePlus } from 'lucide-react'
import { useState, type MouseEventHandler } from 'react'
import { Button, ButtonLink } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { taskLabel } from '@/pages/canvas/editor/image/generation'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { ImageTask } from '@opengencanvas/client/types/image-generation'

export function GenerationHistoryCard({
  task,
  writable,
  busy,
  onOpen,
  onRestore,
}: {
  task: ImageTask
  writable: boolean
  busy: boolean
  onOpen: MouseEventHandler<HTMLButtonElement>
  onRestore: () => void
}) {
  const [failedUrl, setFailedUrl] = useState('')
  const kind = task.kind ?? 'image'
  const Icon = kind === 'audio' ? AudioLines : kind === 'video' ? Clapperboard : Image
  const active = ['queued', 'submitting', 'processing', 'saving'].includes(task.status)
  return (
    <div className="group relative aspect-square rounded-xl bg-card">
      <Button
        variant="media"
        pressScale={1}
        aria-label={`查看${{ image: '图片', video: '视频', audio: '音频' }[kind]}详情：${task.modelName}`}
        onClick={onOpen}
        className="relative size-full overflow-hidden rounded-xl p-0 text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-selection"
      >
        {task.result && kind === 'image' && failedUrl !== task.result.url ? (
          <CanvasPreviewImage
            asset={task.result}
            alt=""
            loading="lazy"
            onError={() => setFailedUrl(task.result!.url)}
            className="size-full object-cover"
          />
        ) : (
          <Icon aria-hidden className="size-12 text-muted-foreground" />
        )}
        <span className="absolute top-2 left-2 rounded-[var(--radius-control)] border border-border bg-black/25 px-1.5 py-0.5 text-sm text-white">
          AI生成
        </span>
        {task.status !== 'succeeded' && (
          <span
            className={cn(
              'absolute inset-x-2 bottom-2 flex items-center justify-center gap-1.5 rounded-lg bg-black/70 px-2 py-2 text-sm text-white',
              task.errorCode && 'text-warning',
            )}
          >
            {active && <Spinner aria-hidden />}
            {taskLabel(task)}
          </span>
        )}
      </Button>
      {task.result && (
        <div className="pointer-events-none absolute inset-x-2 bottom-2 flex gap-1.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100">
          <IconButton
            aria-label="添加到画布"
            disabled={!writable || busy}
            onClick={onRestore}
            className="pointer-events-auto h-9 flex-1 rounded-lg bg-black/60 text-white hover:bg-black/80"
          >
            <SquarePlus />
          </IconButton>
          <Tooltip content="下载素材">
            <ButtonLink
              variant="ghost"
              size="icon"
              aria-label="下载素材"
              href={`${task.result.url}?download=1`}
              download
              className="pointer-events-auto h-9 flex-1 rounded-lg bg-black/60 text-white hover:bg-black/80"
            >
              <Download className="size-3.5" />
            </ButtonLink>
          </Tooltip>
        </div>
      )}
    </div>
  )
}
