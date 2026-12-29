import { Video } from 'lucide-react'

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
import { directorCameraPresets } from '@/pages/canvas/director/presets/camera-presets'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { cn } from '@opengencanvas/ui/lib/utils'

export function DirectorCameraAssetMenu() {
  const addCamera = useDirectorDeskSessionStore((state) => state.addCamera)

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="添加机位"
              className="size-10 rounded-[var(--radius-control)] data-[state=open]:bg-nav-active data-[state=open]:text-contrast"
            >
              <Video className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>添加机位</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        side="top"
        align="start"
        sideOffset={10}
        className="max-h-[calc(100vh-8rem)] w-48 overflow-y-auto"
      >
        {directorCameraPresets.map((preset) => (
          <DropdownMenuItem
            key={preset.id}
            aria-label={`添加${preset.label}机位`}
            className={cn(
              'h-9 rounded-lg px-3 text-sm text-contrast/72',
              preset.id === 'current-view' && 'bg-contrast/8 text-contrast',
            )}
            onSelect={() => addCamera(preset.id)}
          >
            <Video className="text-contrast/70" />
            <span>{preset.label}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
