import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { imageToolTitle } from '@/lib/image-tool/styles'
import { CircleAlert } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { imageToolStatus, imageToolTaskActive } from '@/lib/image-tool/generation'
import { apiErrorMessage } from '@opengencanvas/client/services/api/auth'
import type { ImageToolTask } from '@opengencanvas/client/types/image-tool'

const createdTime = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Asia/Shanghai',
})

export function CreationListItem({
  task,
  onOpen,
}: {
  task: ImageToolTask
  onOpen: (target: HTMLButtonElement) => void
}) {
  const active = imageToolTaskActive(task)
  const error =
    !task.result && !active
      ? task.errorCode
        ? apiErrorMessage(task.errorCode)
        : imageToolStatus[task.status]
      : ''
  return (
    <Button
      type="button"
      variant="ghost"
      aria-label={`查看作品：${imageToolTitle(task)}`}
      pressScale={1}
      onClick={(event) => onOpen(event.currentTarget)}
      className="grid h-auto w-full grid-cols-[56px_minmax(0,1fr)] items-center justify-start gap-x-3 gap-y-1 rounded-lg px-1 py-3 text-left focus-visible:ring-1 focus-visible:ring-contrast/30 focus-visible:outline-none sm:grid-cols-[56px_minmax(0,1fr)_auto] sm:px-3"
    >
      <span className="row-span-2 row-start-1 grid size-14 place-items-center overflow-hidden rounded-lg bg-surface-raised sm:row-span-1">
        {task.result ? (
          <img src={task.result.url} alt="" loading="lazy" className="size-full object-cover" />
        ) : active ? (
          <Spinner aria-label={imageToolStatus[task.status]} className="text-soft" />
        ) : (
          <CircleAlert aria-hidden className="size-3.5 text-error" />
        )}
      </span>
      <span className="col-start-2 row-start-1 min-w-0">
        <span className="block truncate text-sm text-foreground">{imageToolTitle(task)}</span>
        {error && (
          <span className="mt-1 block text-sm leading-5 break-words text-error">{error}</span>
        )}
      </span>
      <time
        dateTime={task.createdAt}
        className="col-start-2 row-start-2 text-sm whitespace-nowrap text-muted-foreground tabular-nums sm:col-start-3 sm:row-start-1"
      >
        {createdTime.format(new Date(task.createdAt))}
      </time>
    </Button>
  )
}
