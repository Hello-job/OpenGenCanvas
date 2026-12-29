import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import { ArrowUpRight, Brush, Eraser } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { EditorSession } from '../use-editor-session'
import { usePropertyMenu } from './use-property-menu'
import { ColorPicker } from './color-picker'
import { StrokeColorButton } from './stroke-color-button'

const toolButtonClass =
  'rounded-control text-soft aria-pressed:bg-accent aria-pressed:text-foreground'

export function BrushProperties({
  options,
  showDrawToolbar,
  penHint,
}: {
  options: EditorSession['options']
  showDrawToolbar: boolean
  penHint: boolean
}) {
  const { t } = useI18n()
  const { activeTool, handleToolSelect, brushWidth, setBrushWidth, strokeRgba, setStrokeColor } =
    options
  const color = usePropertyMenu()
  const drawingTool = activeTool === 'arrow' ? 'arrow' : 'freedraw'
  const ToolIcon = drawingTool === 'arrow' ? ArrowUpRight : Brush
  return (
    <div
      inert={!showDrawToolbar || (activeTool === 'pen' && penHint)}
      className={cn(
        'absolute top-0 left-1/2 -translate-x-1/2 transition-[translate,opacity] duration-150 ease-out motion-reduce:transition-none',
        showDrawToolbar && (activeTool !== 'pen' || !penHint)
          ? 'translate-y-0 opacity-100'
          : 'pointer-events-none -translate-y-3 opacity-0',
      )}
    >
      <div className="flex items-center gap-1 rounded-dialog border border-line bg-surface-raised p-1">
        {activeTool !== 'rect' && (
          <div className="flex items-center gap-1 border-r border-line pr-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={toolButtonClass}
              aria-label={t(
                drawingTool === 'arrow' ? 'canvas.imageEditor.arrow' : 'canvas.imageEditor.brush',
              )}
              aria-pressed={activeTool === drawingTool}
              onClick={() => handleToolSelect(drawingTool)}
            >
              <ToolIcon size={14} aria-hidden />
            </Button>
            {activeTool !== 'arrow' && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className={toolButtonClass}
                aria-label={t('canvas.imageEditor.eraser')}
                aria-pressed={activeTool === 'eraser'}
                onClick={() => handleToolSelect('eraser')}
              >
                <Eraser size={14} aria-hidden />
              </Button>
            )}
          </div>
        )}
        <StrokeColorButton menu={color} color={strokeRgba} />
      </div>
      {color.open && showDrawToolbar && (
        <div
          className="absolute top-full left-1/2 z-50 mt-2 w-60 max-w-[calc(100vw-1rem)] -translate-x-1/2 rounded-dialog border border-line bg-popover p-3 text-sm text-popover-foreground shadow-dropdown"
          {...color.panelProps}
        >
          <div className="mb-2 flex items-center justify-between text-soft">
            <span>{t('canvas.imageEditor.brushWidth')}</span>
            <span>{brushWidth}</span>
          </div>
          <input
            type="range"
            aria-label={t('canvas.imageEditor.brushWidth')}
            min={1}
            max={100}
            value={brushWidth}
            onChange={(event) => setBrushWidth(Number(event.target.value))}
            className="w-full accent-foreground"
          />

          <ColorPicker value={strokeRgba} onChange={setStrokeColor} variant="brush" />
        </div>
      )}
    </div>
  )
}
