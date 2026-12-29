import {
  Brush,
  Eraser,
  MapPin,
  MousePointer2,
  Redo2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { RegionTool } from '@/lib/image-tool/edit-regions'
const modes = [
  ['mark', '标记', MapPin],
  ['brush', '画笔', Brush],
  ['arrow', '箭头', MousePointer2],
  ['text', '文字', Type],
  ['eraser', '橡皮擦', Eraser],
] as const
export function RegionToolbar({
  tool,
  onTool,
  disabled,
  onUndo,
  onRedo,
  zoom,
  onZoom,
}: {
  tool: RegionTool
  onTool: (v: RegionTool) => void
  disabled: boolean
  onUndo?: () => void
  onRedo?: () => void
  zoom: number
  onZoom: (v: number) => void
}) {
  return (
    <div
      role="group"
      aria-label="图片标记工具"
      className="mx-auto flex max-w-full shrink-0 items-center gap-0.5 overflow-x-auto rounded-xl bg-card p-1"
    >
      {modes.map(([id, label, Icon]) => (
        <Tooltip key={id} content={label}>
          <IconButton
            aria-label={label}
            aria-pressed={tool === id}
            disabled={disabled}
            onClick={() => onTool(id)}
            className={cn(tool === id && 'bg-nav-active')}
          >
            <Icon />
          </IconButton>
        </Tooltip>
      ))}
      <IconButton aria-label="撤销" disabled={disabled || !onUndo} onClick={onUndo}>
        <Undo2 />
      </IconButton>
      <IconButton aria-label="重做" disabled={disabled || !onRedo} onClick={onRedo}>
        <Redo2 />
      </IconButton>
      <IconButton aria-label="缩小" disabled={zoom <= 50} onClick={() => onZoom(zoom - 25)}>
        <ZoomOut />
      </IconButton>
      <Button size="sm" variant="ghost" aria-label="重置缩放" onClick={() => onZoom(100)}>
        {zoom}%
      </Button>
      <IconButton aria-label="放大" disabled={zoom >= 200} onClick={() => onZoom(zoom + 25)}>
        <ZoomIn />
      </IconButton>
    </div>
  )
}
