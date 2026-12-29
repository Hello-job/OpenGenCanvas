import { CanvasPreviewImage } from '@/pages/canvas/components/canvas-preview-image'
import type { CSSProperties, PointerEvent, KeyboardEvent } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  layerURL,
  type ImageLayer,
  type LayerComposition,
} from '@/pages/canvas/editor/image/layers/document'

export function LayerScene({
  doc,
  preview = false,
  selected,
  disabled,
  onStart,
  onKey,
}: {
  doc: LayerComposition
  preview?: boolean
  selected?: string
  disabled?: boolean
  onStart?: (event: PointerEvent<HTMLButtonElement>, layer: ImageLayer, corner?: string) => void
  onKey?: (event: KeyboardEvent<HTMLButtonElement>, layer: ImageLayer, corner?: string) => void
}) {
  const Image = preview ? CanvasPreviewImage : 'img'
  return (
    <div
      className={onStart ? 'relative size-full' : 'relative size-full overflow-hidden'}
      aria-label="图层画面"
    >
      {doc.layers.map((layer) => {
        if (!layer.visible) return null
        const style: CSSProperties = {
          left: `${layer.x * 100}%`,
          top: `${layer.y * 100}%`,
          width: `${layer.width * 100}%`,
          height: `${layer.height * 100}%`,
          opacity: layer.opacity,
          transform: `rotate(${layer.rotation}deg) scale(${layer.flipX ? -1 : 1},${layer.flipY ? -1 : 1})`,
        }
        return (
          <div key={layer.id} className="absolute" style={style}>
            {onStart ? (
              <>
                <Button
                  aria-label={`移动图层 ${layer.name}`}
                  disabled={disabled}
                  onPointerDown={(event) => onStart(event, layer)}
                  onKeyDown={(event) => onKey?.(event, layer)}
                  className="absolute inset-0 size-full min-h-0 min-w-0 touch-none rounded-none bg-transparent p-0 hover:bg-transparent focus-visible:ring-1 focus-visible:ring-contrast/50"
                >
                  <img
                    src={layerURL(layer.assetId)}
                    alt={layer.name}
                    draggable={false}
                    className="pointer-events-none size-full object-fill"
                  />
                </Button>
                {selected === layer.id && (
                  <>
                    <div className="pointer-events-none absolute inset-0 border border-contrast/80" />
                    {['tl', 'tr', 'bl', 'br'].map((corner) => (
                      <Button
                        key={corner}
                        aria-label={`调整图层${{ tl: '左上', tr: '右上', bl: '左下', br: '右下' }[corner]}`}
                        disabled={disabled}
                        onPointerDown={(event) => onStart(event, layer, corner)}
                        onKeyDown={(event) => onKey?.(event, layer, corner)}
                        className="absolute grid size-8 touch-none place-items-center rounded-full bg-transparent p-0"
                        style={{
                          left: corner.includes('l') ? -16 : undefined,
                          right: corner.includes('r') ? -16 : undefined,
                          top: corner.includes('t') ? -16 : undefined,
                          bottom: corner.includes('b') ? -16 : undefined,
                        }}
                      >
                        <span className="size-2 rounded-sm bg-white" />
                      </Button>
                    ))}
                  </>
                )}
              </>
            ) : (
              <Image
                src={layerURL(layer.assetId)}
                alt={layer.name}
                draggable={false}
                className="pointer-events-none size-full object-fill"
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
