import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import { ChevronDown } from 'lucide-react'
import { cn } from '@opengencanvas/ui/lib/utils'
import { EXPORT_RESOLUTIONS } from '../document/canvas-presets'
import type { EditorSession } from '../use-editor-session'
import { usePropertyMenu } from './use-property-menu'
import { ColorPicker } from './color-picker'

export function CanvasSettings({ doc, viewport }: Pick<EditorSession, 'doc' | 'viewport'>) {
  const { t } = useI18n()
  const { aspect, background, updateBackground, setAspect, setCanvasSize } = doc
  const { snapshot } = doc.history
  const { scheduleFitToViewport } = viewport
  const ratio = usePropertyMenu()
  const color = usePropertyMenu()
  return (
    <div className="flex items-center gap-2">
      <div className="relative">
        <button
          {...ratio.triggerProps}
          type="button"
          aria-expanded={ratio.open}
          onClick={ratio.toggle}
          className="flex h-8 items-center gap-1 rounded-full border border-line bg-accent px-2 text-sm"
        >
          {aspect === 'custom' ? t('canvas.imageEditor.custom') : aspect}
          <ChevronDown size={14} className="text-muted-foreground" aria-hidden />
        </button>
        {ratio.open && (
          <div
            {...ratio.panelProps}
            className="absolute top-10 left-0 z-50 w-28 rounded-navigation border border-line bg-popover p-2 text-sm"
          >
            {EXPORT_RESOLUTIONS.map((item) => (
              <button
                key={item.aspect}
                type="button"
                onClick={() => {
                  if (item.size || aspect !== item.aspect) snapshot()
                  if (item.size) {
                    setCanvasSize({
                      width: item.size.w,
                      height: item.size.h,
                    })
                  }
                  setAspect(item.aspect)
                  ratio.close()
                  scheduleFitToViewport(true, true)
                }}
                className={cn(
                  'flex w-full items-center justify-between rounded-control px-2 py-1 text-left text-soft hover:bg-accent',
                  aspect === item.aspect && 'bg-secondary text-foreground',
                )}
              >
                {item.aspect === 'custom' ? t('canvas.imageEditor.custom') : item.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="relative">
        <button
          type="button"
          aria-label={t('canvas.imageEditor.settings')}
          title={t('canvas.imageEditor.settings')}
          onClick={color.toggle}
          className="flex size-8 items-center justify-center rounded-full border border-line p-1"
          {...color.triggerProps}
        >
          <span className="size-full rounded-full" style={{ backgroundColor: background }} />
        </button>
        {color.open && (
          <div
            className="absolute top-10 left-0 z-50 w-60 rounded-content border border-line bg-popover p-3 text-sm shadow-2xl"
            {...color.panelProps}
          >
            <ColorPicker
              value={background}
              onChange={updateBackground}
              onBeginDrag={doc.history.beginPropertyDrag}
              variant="background"
            />
          </div>
        )}
      </div>
    </div>
  )
}
