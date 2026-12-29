import { Move3d, Rotate3d, Scaling } from 'lucide-react'

import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@opengencanvas/ui/components/ui/beui/tooltip'
import type { DirectorTransformMode } from '@/types/director'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { cn } from '@opengencanvas/ui/lib/utils'

const transformItems: Array<{
  mode: DirectorTransformMode
  label: string
  shortcut: string
  Icon: typeof Move3d
}> = [
  { mode: 'translate', label: '移动', shortcut: 'W', Icon: Move3d },
  { mode: 'rotate', label: '旋转', shortcut: 'E', Icon: Rotate3d },
  { mode: 'scale', label: '缩放', shortcut: 'R', Icon: Scaling },
]

export function DirectorTransformModeMenu() {
  const transformMode = useDirectorDeskSessionStore((state) => state.transformMode)
  const setTransformMode = useDirectorDeskSessionStore((state) => state.setTransformMode)
  const activeItem = transformItems.find((item) => item.mode === transformMode) ?? transformItems[0]

  const ActiveIcon = activeItem.Icon

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={`变换工具：${activeItem.label}`}
              className="size-10 rounded-[var(--radius-control)] bg-contrast/8 text-contrast hover:bg-contrast/14 data-[state=open]:bg-nav-active"
            >
              <ActiveIcon className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>
          {activeItem.label}工具（{activeItem.shortcut}）
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        side="top"
        align="start"
        sideOffset={10}
        className="w-44 border-contrast/12 bg-surface-dim/98 p-1.5"
      >
        {transformItems.map(({ mode, label, shortcut, Icon }) => (
          <DropdownMenuItem
            key={mode}
            className={cn(
              'h-10 rounded-xl px-3 text-sm text-contrast/72 focus:bg-contrast/10',
              transformMode === mode && 'bg-contrast/10 text-contrast',
            )}
            onSelect={() => setTransformMode(mode)}
          >
            <Icon className="size-3.5" />
            <span>{label}</span>
            <kbd className="ml-auto font-sans text-sm text-contrast/35 light:text-muted-foreground">
              {shortcut}
            </kbd>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
