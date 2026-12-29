import { useContext, useState } from 'react'
import { Ellipsis } from 'lucide-react'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { mediaFollowupLabels, mediaFollowupModes } from '@/pages/agent/utils/media-followup'
import { MediaFollowupContext } from '@/pages/agent/components/media/media-followup-context'
import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'

export function MediaFollowupActions({
  request,
  index,
  stale,
}: {
  request: AgentMediaRequest
  index: number
  stale: boolean
}) {
  const context = useContext(MediaFollowupContext)
  const [open, setOpen] = useState(false)
  const modes = mediaFollowupModes(request)
  if (!context || !modes.length) return null
  return (
    <Popover.Root open={open && !context.disabled && !stale} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <IconButton
          aria-label={`第 ${index} 张图片操作`}
          disabled={stale || context.disabled}
          className="absolute top-0 right-0 size-8 text-white opacity-0 group-focus-within/output:opacity-100 group-hover/output:opacity-100 [@media(hover:none)]:opacity-100"
        >
          <span className="grid size-6 place-items-center rounded-[var(--radius-control)] bg-black/70">
            <Ellipsis className="size-3.5" />
          </span>
        </IconButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="end"
          sideOffset={4}
          collisionPadding={8}
          aria-label={`第 ${index} 张图片操作`}
          className="z-[110] flex w-36 flex-col rounded-[var(--radius-dialog)] border border-border bg-popover p-2 text-sm shadow-panel"
        >
          {modes.map((mode) => (
            <Button
              key={mode}
              variant="ghost"
              size="sm"
              className="justify-start"
              disabled={stale || context.disabled}
              onClick={() => {
                context.select(request, mode, index)
                setOpen(false)
              }}
            >
              {mediaFollowupLabels[mode]}
            </Button>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
