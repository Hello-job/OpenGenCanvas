import { Ratio, RectangleHorizontal, RectangleVertical, Scan, Square } from 'lucide-react'
import type { ReactNode } from 'react'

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
import type { DirectorAspectRatio } from '@/types/director'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { directorAspectRatioOptions } from '@/pages/canvas/director/utils/aspect-ratio'
import { cn } from '@opengencanvas/ui/lib/utils'

const ratioPreviewIcons: Readonly<Record<DirectorAspectRatio, ReactNode>> = {
  auto: <Scan className="size-8" strokeWidth={1.8} />,
  '21:9': <RectangleHorizontal className="size-8" strokeWidth={1.8} />,
  '16:9': <RectangleHorizontal className="size-8" strokeWidth={1.8} />,
  '4:3': <RectangleHorizontal className="size-8" strokeWidth={1.8} />,
  '1:1': <Square className="size-8" strokeWidth={1.8} />,
  '3:4': <RectangleVertical className="size-8" strokeWidth={1.8} />,
  '9:16': <RectangleVertical className="size-8" strokeWidth={1.8} />,
}

export function DirectorAspectRatioMenu() {
  const aspectRatio = useDirectorDeskSessionStore((state) => state.project?.aspectRatio ?? 'auto')
  const setAspectRatio = useDirectorDeskSessionStore((state) => state.setAspectRatio)

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={`画面比例：${aspectRatio === 'auto' ? 'Auto' : aspectRatio}`}
              className="size-10 rounded-[var(--radius-control)] data-[state=open]:bg-nav-active data-[state=open]:text-contrast"
            >
              <Ratio className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>画面比例：{aspectRatio === 'auto' ? 'Auto' : aspectRatio}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        side="top"
        align="center"
        sideOffset={10}
        className="w-[410px] border-contrast/12 bg-surface-dim/98 p-4"
      >
        <p className="mb-3 px-1 text-sm font-medium text-contrast/62">比例</p>
        <div className="grid grid-cols-4 gap-2">
          {directorAspectRatioOptions.map((option) => (
            <DropdownMenuItem
              key={option.value}
              aria-label={`设置画面比例为 ${option.label}`}
              className={cn(
                'flex h-[96px] flex-col items-center justify-center gap-2 rounded-xl border border-border bg-contrast/[0.025] p-2 text-sm text-contrast/55 focus:bg-contrast/10 focus:text-contrast light:text-muted-foreground',
                aspectRatio === option.value && 'border-contrast/65 bg-contrast/10 text-contrast',
              )}
              onSelect={() => setAspectRatio(option.value)}
            >
              {ratioPreviewIcons[option.value]}
              <span>{option.label}</span>
            </DropdownMenuItem>
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
