import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import { ArrowDownToLine, ArrowUpToLine, Maximize, Trash2 } from 'lucide-react'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { EditorSession } from '../use-editor-session'
import { TextProperties } from './text-properties'
import { ShapeProperties } from './shape-properties'
import { ImageProperties } from './image-properties'

export function LayerProperties({
  doc,
  layers,
  options,
  crop,
  cutout,
  sources,
  showLayerToolbar,
  penHint,
}: Pick<EditorSession, 'doc' | 'layers' | 'options' | 'crop' | 'cutout' | 'sources'> & {
  showLayerToolbar: boolean
  penHint: boolean
}) {
  const { t } = useI18n()
  const { activeTool } = options
  const { imageCrop } = crop
  const { selectedElement } = doc
  const { resetSelectedLayer, moveLayerToFront, moveLayerToBack, deleteSelectedElement } = layers
  return (
    <div
      inert={!showLayerToolbar || (activeTool === 'pen' && penHint)}
      className={cn(
        'absolute top-0 left-1/2 -translate-x-1/2 transition-all duration-300 ease-out',
        showLayerToolbar && activeTool !== 'pen'
          ? 'translate-y-0 opacity-100'
          : 'pointer-events-none -translate-y-3 opacity-0',
      )}
    >
      <div className="group/container relative flex h-fit items-center gap-1 overflow-visible rounded-[12px] border border-zinc-700 bg-zinc-800 p-[4px] transition-colors duration-300">
        {!imageCrop && (
          <>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={resetSelectedLayer}
                className="group/button relative flex h-8 items-center justify-center rounded-control bg-surface px-2 py-1 text-sm text-foreground transition-colors duration-300 hover:bg-muted"
              >
                <Maximize className="size-3.5" />
                <span className="ml-0 max-w-0 overflow-hidden text-sm whitespace-nowrap opacity-0 transition-[max-width,margin,opacity] duration-300 ease-out group-hover/button:ml-2 group-hover/button:max-w-[16ch] group-hover/button:opacity-100">
                  {t('canvas.imageEditor.resetPosition')}
                </span>
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  title={t('canvas.imageEditor.front')}
                  onClick={moveLayerToFront}
                  className="flex h-8 items-center justify-center rounded-control px-2 py-1 text-sm text-foreground transition-colors duration-300 hover:bg-muted"
                >
                  <ArrowUpToLine className="size-3.5" />
                </button>
                <button
                  type="button"
                  title={t('canvas.imageEditor.back')}
                  onClick={moveLayerToBack}
                  className="flex h-8 items-center justify-center rounded-control px-2 py-1 text-sm text-foreground transition-colors duration-300 hover:bg-muted"
                >
                  <ArrowDownToLine className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={deleteSelectedElement}
                  className="flex h-8 items-center justify-center rounded-control px-2 py-1 text-sm text-foreground transition-colors duration-300 hover:bg-muted"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            </div>
            <div className="stroke-picker-divider" />
          </>
        )}

        {selectedElement?.type === 'text' && (
          <TextProperties
            selectedElement={selectedElement}
            updateSelectedText={layers.updateSelectedText}
            beginPropertyDrag={doc.history.beginPropertyDrag}
          />
        )}
        {selectedElement?.type === 'image' && (
          <ImageProperties
            selectedElement={selectedElement}
            crop={crop}
            cutout={cutout}
            updateSelectedImage={layers.updateSelectedImage}
            replaceImage={sources.replaceImage}
          />
        )}
        {selectedElement && selectedElement.type !== 'image' && selectedElement.type !== 'text' && (
          <ShapeProperties
            selectedElement={selectedElement}
            options={options}
            updateSelectedShape={layers.updateSelectedShape}
            beginPropertyDrag={doc.history.beginPropertyDrag}
          />
        )}
      </div>
    </div>
  )
}
