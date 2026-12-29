import React from 'react'
import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  Check,
  Crop,
  FlipHorizontal,
  FlipVertical,
  Replace,
  Scissors,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { ImageElement } from '../document/types'
import type { EditorSession } from '../use-editor-session'
import { usePropertyMenu } from './use-property-menu'

export function ImageProperties({
  selectedElement,
  crop,
  cutout,
  updateSelectedImage,
  replaceImage,
}: Pick<EditorSession, 'crop' | 'cutout'> & {
  selectedElement: ImageElement
  updateSelectedImage: EditorSession['layers']['updateSelectedImage']
  replaceImage: EditorSession['sources']['replaceImage']
}) {
  const { t } = useI18n()
  const { imageCrop, startImageCrop, confirmImageCrop, cancelImageCrop } = crop
  const { handleImageCutout, cutoutSubmitting } = cutout
  const opacity = usePropertyMenu()
  const replaceInput = React.useRef<HTMLInputElement>(null)
  return (
    <div className="flex h-full items-center gap-1">
      {imageCrop && imageCrop.id === selectedElement.id ? (
        <>
          <button
            type="button"
            title={t('canvas.imageEditor.applyCrop')}
            onClick={confirmImageCrop}
            className="flex size-8 items-center justify-center rounded-control bg-surface text-foreground transition-colors duration-300 hover:bg-muted"
          >
            <Check className="size-3.5" />
          </button>
          <button
            type="button"
            title={t('canvas.imageEditor.cancel')}
            onClick={cancelImageCrop}
            className="flex size-8 items-center justify-center rounded-control bg-surface text-foreground transition-colors duration-300 hover:bg-muted"
          >
            <X className="size-3.5" />
          </button>
        </>
      ) : (
        <>
          <Button
            variant="ghost"
            size="icon"
            title={t('canvas.imageEditor.replace')}
            aria-label={t('canvas.imageEditor.replace')}
            onClick={() => replaceInput.current?.click()}
          >
            <Replace size={14} />
          </Button>
          <button
            type="button"
            title={t('canvas.mediaToolCutout')}
            disabled={cutoutSubmitting}
            onClick={() => void handleImageCutout()}
            className="flex size-8 items-center justify-center rounded-control bg-surface text-foreground transition-colors duration-300 hover:bg-muted"
          >
            <Scissors className="size-3.5" />
          </button>
          <button
            type="button"
            title={t('canvas.imageEditor.crop')}
            onClick={() => {
              opacity.close()
              startImageCrop()
            }}
            className="flex size-8 items-center justify-center rounded-control bg-surface text-foreground transition-colors duration-300 hover:bg-muted"
          >
            <Crop className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label={t('canvas.layerSplitFlipHorizontal')}
            onClick={() =>
              updateSelectedImage({
                flipX: !selectedElement.flipX,
              })
            }
            className="flex size-8 items-center justify-center rounded-control bg-surface text-foreground transition-colors duration-300 hover:bg-muted"
          >
            <FlipHorizontal className="size-3.5" />
          </button>
          <button
            type="button"
            aria-label={t('canvas.layerSplitFlipVertical')}
            onClick={() =>
              updateSelectedImage({
                flipY: !selectedElement.flipY,
              })
            }
            className="flex size-8 items-center justify-center rounded-control bg-surface text-foreground transition-colors duration-300 hover:bg-muted"
          >
            <FlipVertical className="size-3.5" />
          </button>
          <div className="relative" {...opacity.panelProps}>
            <button
              type="button"
              onClick={opacity.toggle}
              className={cn(
                'flex size-8 items-center justify-center rounded-control bg-surface text-foreground transition-colors duration-300 hover:bg-muted',
                opacity.open && 'bg-zinc-900',
              )}
              {...opacity.triggerProps}
            >
              <SlidersHorizontal className="size-3.5" />
            </button>
            {opacity.open && (
              <div className="absolute top-full left-full z-50 mt-2 w-44 rounded-navigation border border-line bg-popover p-3 text-sm text-soft">
                <div className="mb-2 flex items-center justify-between">
                  <span>{t('canvas.imageEditor.opacity')}</span>
                  <span>{Math.round((selectedElement.opacity ?? 1) * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round((selectedElement.opacity ?? 1) * 100)}
                  onChange={(event) =>
                    updateSelectedImage({
                      opacity: Number(event.target.value) / 100,
                    })
                  }
                  className="w-full"
                />
              </div>
            )}
          </div>
        </>
      )}
      <input
        ref={replaceInput}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void replaceImage(selectedElement.id, file)
        }}
      />
    </div>
  )
}
