import { Image, Trash2 } from 'lucide-react'

import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@opengencanvas/ui/components/ui/beui/tooltip'

type DirectorConnectedPanoramaCardProps = {
  label: string
  onRemove: () => void
  url?: string
}

export function DirectorConnectedPanoramaCard({
  label,
  onRemove,
  url,
}: DirectorConnectedPanoramaCardProps) {
  return (
    <div className="space-y-2.5">
      <h4 className="text-sm font-medium text-contrast/48 light:text-muted-foreground">
        已连接全景图
      </h4>
      <div className="group relative aspect-[2.15/1] overflow-hidden rounded-xl border border-border bg-black/28">
        {url ? (
          <img src={url} alt={label} className="size-full object-cover" draggable={false} />
        ) : (
          <div className="grid size-full place-items-center">
            <Image className="size-3.5 text-contrast/18 light:text-muted-foreground" />
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/82 via-transparent to-black/20" />
        <p className="pointer-events-none absolute inset-x-3 bottom-2 truncate text-sm text-white/78">
          {label}
        </p>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={`解除全景图连接 ${label}`}
              className="absolute top-2 right-2 size-8 rounded-lg bg-black/58 text-white/78 opacity-0 shadow-md backdrop-blur-sm transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:bg-rose-500/24 hover:text-rose-200"
              onClick={onRemove}
            >
              <Trash2 className="size-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>解除全景图连接</TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
}
