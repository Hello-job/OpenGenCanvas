import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import { Eraser, Square } from 'lucide-react'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { EditorSession } from '../use-editor-session'
import type { EditorElement } from '../document/types'
import { usePropertyMenu } from './use-property-menu'
import { ColorPicker } from './color-picker'
import { StrokeColorButton } from './stroke-color-button'

export function ShapeProperties({
  selectedElement,
  options,
  updateSelectedShape,
  beginPropertyDrag,
}: {
  selectedElement: Exclude<EditorElement, { type: 'text' | 'image' }>
  options: EditorSession['options']
  updateSelectedShape: EditorSession['layers']['updateSelectedShape']
  beginPropertyDrag: EditorSession['doc']['history']['beginPropertyDrag']
}) {
  const { t } = useI18n()
  const { activeTool, setActiveTool, setBrushWidth, brushWidth } = options
  const layerWidth = selectedElement.strokeWidth || brushWidth
  const color = usePropertyMenu()
  const radius = usePropertyMenu()
  return (
    <div className="flex h-full items-center gap-1">
      {(selectedElement.type === 'path' || selectedElement.type === 'pen') && (
        <button
          type="button"
          onClick={() => setActiveTool('eraser')}
          className={cn(
            'flex size-8 items-center justify-center rounded-control px-2 py-1 text-sm text-foreground transition-colors duration-300 hover:bg-muted',
            activeTool === 'eraser' && 'bg-surface',
          )}
        >
          <Eraser className="size-3.5" />
        </button>
      )}
      <div className="relative" {...color.panelProps}>
        <StrokeColorButton menu={color} color={selectedElement.stroke} />

        {color.open && (
          <div className="absolute top-full left-full z-50 mt-2 w-60 rounded-content border border-line bg-popover p-3 text-sm shadow-2xl">
            <div className="mb-2 flex items-center justify-between text-soft">
              <span>{t('canvas.imageEditor.brushWidth')}</span>
              <span className="text-muted-foreground">{layerWidth}</span>
            </div>
            <input
              type="range"
              min={1}
              max={100}
              value={layerWidth}
              onChange={(event) => {
                const nextWidth = Number(event.target.value)
                setBrushWidth(nextWidth)
                updateSelectedShape({
                  strokeWidth: nextWidth,
                })
              }}
              className="w-full"
            />

            <ColorPicker
              value={selectedElement.stroke}
              onChange={(stroke) => updateSelectedShape({ stroke })}
              onBeginDrag={beginPropertyDrag}
              variant="shape"
            />
          </div>
        )}
      </div>
      {selectedElement.type === 'rect' && (
        <div className="relative" {...radius.panelProps}>
          <button
            type="button"
            onClick={radius.toggle}
            className={cn(
              'flex size-8 items-center justify-center rounded-control bg-surface text-foreground transition-colors duration-300 hover:bg-muted',
              radius.open && 'bg-zinc-900',
            )}
            {...radius.triggerProps}
          >
            <Square className="size-3.5" />
          </button>
          {radius.open && (
            <div className="absolute top-full left-full z-50 mt-2 w-48 rounded-navigation border border-line bg-popover p-3 text-sm text-soft">
              <div className="mb-2 flex items-center justify-between">
                <span>{t('canvas.imageEditor.cornerRadius')}</span>
                <span>{Math.round(selectedElement.cornerRadius ?? 0)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={selectedElement.cornerRadius ?? 0}
                onChange={(event) =>
                  updateSelectedShape({
                    cornerRadius: Number(event.target.value),
                  })
                }
                className="w-full"
              />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
