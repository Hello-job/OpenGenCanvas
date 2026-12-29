import { useContext, useEffect, useRef, useState } from 'react'
import { Camera, ChevronDown } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { cn } from '@opengencanvas/ui/lib/utils'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { MenuList } from '@opengencanvas/ui/components/ui/beui/menu-list'
import {
  ActiveToolWorkspaceContext,
  useToolWorkspace,
} from '@/pages/canvas/components/tools/workspace-context'
import type { VideoFrameKind } from '@/types/video-tools'
export const frameLabels = { current: '当前帧', first: '首帧', last: '末帧' } as const

// tamen-web MediaActionMenu: mouse hover opens, mouse click captures the selected
// frame; keyboard and touch open the choices through the existing Radix trigger.
export function VideoFrameTrigger({
  nodeId,
  player = false,
}: {
  nodeId: string
  player?: boolean
}) {
  const TriggerButton = player ? IconButton : Button
  const open = useToolWorkspace(),
    active = useContext(ActiveToolWorkspaceContext)
  const [kind, setKind] = useState<VideoFrameKind>('current'),
    [expanded, setExpanded] = useState(false)
  const pointerOpened = useRef(false),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const disabled = !!active?.busy || (active?.nodeId === nodeId && active.id === 'video.trim')
  const cancelClose = () => {
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
  }
  const changeOpen = (value: boolean) => {
    cancelClose()
    setExpanded(value)
  }
  const leave = (event: React.PointerEvent) => {
    if (event.pointerType === 'mouse') {
      cancelClose()
      timer.current = setTimeout(() => setExpanded(false), 120)
    }
  }
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    [],
  )
  return (
    <Popover.Root open={expanded && !disabled} onOpenChange={changeOpen}>
      <Popover.Trigger asChild>
        <TriggerButton
          variant="ghost"
          size={player ? 'icon' : 'sm'}
          className={cn('h-8 gap-1.5 px-2 text-sm', player && 'w-8 p-0')}
          {...(player ? { tooltipDisabled: expanded } : {})}
          disabled={disabled}
          aria-label={player ? '视频截帧' : `提取${frameLabels[kind]}`}
          onPointerEnter={(event) => {
            if (!player && event.pointerType === 'mouse' && !disabled) {
              pointerOpened.current = true
              changeOpen(true)
            }
          }}
          onPointerLeave={leave}
          onPointerDown={(event) => {
            event.stopPropagation()
            if (!player && event.pointerType === 'mouse') event.preventDefault()
            else pointerOpened.current = false
          }}
          onClick={(event) => {
            event.stopPropagation()
            if (!player && event.detail > 0 && pointerOpened.current) {
              event.preventDefault()
              changeOpen(false)
              open('video.frame', nodeId, { frame: kind })
            }
          }}
          onDoubleClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            pointerOpened.current = false
            cancelClose()
            event.stopPropagation()
          }}
        >
          <Camera className="size-3.5" />
          {!player && (
            <>
              {frameLabels[kind]}
              <ChevronDown className="size-3.5" />
            </>
          )}
        </TriggerButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label="截帧选项"
          data-canvas-controls
          side={player ? 'top' : 'bottom'}
          sideOffset={8}
          onOpenAutoFocus={(event) => {
            if (pointerOpened.current) event.preventDefault()
          }}
          onCloseAutoFocus={(event) => {
            if (pointerOpened.current) event.preventDefault()
          }}
          onPointerEnter={cancelClose}
          onPointerLeave={leave}
          className="z-[1200] min-w-32 rounded-[var(--radius-dialog)] border border-border bg-popover p-2 text-sm shadow-panel"
        >
          <MenuList>
            {(['current', 'first', 'last'] as const).map((value) => (
              <Button
                key={value}
                variant="ghost"
                size="sm"
                className="h-8 w-full justify-start px-3"
                aria-pressed={value === kind}
                onClick={() => {
                  setKind(value)
                  changeOpen(false)
                  open('video.frame', nodeId, { frame: value })
                }}
              >
                {frameLabels[value]}
              </Button>
            ))}
          </MenuList>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
