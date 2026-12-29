import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { Check, Maximize2, SendToBack, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@opengencanvas/ui/components/ui/beui/tooltip'
import type { DirectorCameraShot } from '@/types/director'

type DirectorCameraShotCardProps = {
  onDelete: () => void
  onPreview: () => void
  onSendToCanvas: () => Promise<boolean>
  shot: DirectorCameraShot
}

export function DirectorCameraShotCard({
  onDelete,
  onPreview,
  onSendToCanvas,
  shot,
}: DirectorCameraShotCardProps) {
  const [sendStatus, setSendStatus] = useState<'idle' | 'sending' | 'done' | 'error'>('idle')
  const previewUrl = shot.previewUrl ?? shot.url

  const sendToCanvas = async () => {
    setSendStatus('sending')
    const sent = await onSendToCanvas()
    setSendStatus(sent ? 'done' : 'error')
  }

  return (
    <article className="min-w-0">
      <div className="group relative aspect-video overflow-hidden rounded-xl border border-border bg-black/45">
        {previewUrl ? (
          <img src={previewUrl} alt={shot.name} className="size-full object-contain" />
        ) : null}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex h-9 translate-y-full items-center justify-center gap-0.5 bg-black/62 px-1 opacity-0 backdrop-blur-sm transition-[transform,opacity] duration-150 group-focus-within:pointer-events-auto group-focus-within:translate-y-0 group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-8 rounded-lg text-contrast/72 hover:bg-contrast/14 hover:text-rose-300"
                aria-label={`删除截图 ${shot.name}`}
                onClick={onDelete}
              >
                <Trash2 className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>删除截图</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-8 rounded-lg text-contrast/72 hover:bg-contrast/14 hover:text-contrast/70"
                aria-label={`发送 ${shot.name} 到画布`}
                disabled={sendStatus === 'sending'}
                onClick={() => void sendToCanvas()}
              >
                {sendStatus === 'sending' ? (
                  <Spinner aria-hidden />
                ) : sendStatus === 'done' ? (
                  <Check className="size-3.5 text-contrast/70" />
                ) : (
                  <SendToBack className="size-3.5" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {sendStatus === 'error' ? '发送失败，点击重试' : '发送到画布'}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-8 rounded-lg text-contrast/72 hover:bg-contrast/14 hover:text-contrast"
                aria-label={`放大查看 ${shot.name}`}
                onClick={onPreview}
              >
                <Maximize2 className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>放大查看</TooltipContent>
          </Tooltip>
        </div>
      </div>
      <p
        className="mt-1.5 truncate text-sm text-contrast/42 light:text-muted-foreground"
        title={shot.name}
      >
        {shot.name}
      </p>
    </article>
  )
}
