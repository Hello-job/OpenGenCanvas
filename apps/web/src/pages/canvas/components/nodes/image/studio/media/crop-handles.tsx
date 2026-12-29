import { cn } from '@opengencanvas/ui/lib/utils'
import type { ImageElement } from '../document/types'
import type { EditorSession } from '../use-editor-session'

const handles = [
  ['nw', 'left-0 top-0 -translate-x-1/2 -translate-y-1/2 cursor-nwse-resize'],
  ['ne', 'right-0 top-0 translate-x-1/2 -translate-y-1/2 cursor-nesw-resize'],
  ['sw', 'left-0 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-nesw-resize'],
  ['se', 'right-0 bottom-0 translate-x-1/2 translate-y-1/2 cursor-nwse-resize'],
  ['n', 'left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize'],
  ['s', 'left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-ns-resize'],
  ['w', 'left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize'],
  ['e', 'right-0 top-1/2 translate-x-1/2 -translate-y-1/2 cursor-ew-resize'],
] as const

export function CropHandles({
  crop,
  selected,
}: {
  crop: EditorSession['crop']
  selected: ImageElement
}) {
  const { imageCrop, handleImageCropStart, handleImageCropMove, handleImageCropEnd } = crop
  if (!imageCrop || imageCrop.id !== selected.id) return null
  const rect = imageCrop.rect
  return (
    <div
      className="pointer-events-none absolute inset-0"
      style={{
        transform: `rotate(${selected.rotation ?? 0}deg)`,
        transformOrigin: `${selected.x + selected.width / 2}px ${selected.y + selected.height / 2}px`,
      }}
    >
      <div
        className="pointer-events-auto absolute border border-white/60 bg-secondary"
        style={{
          left: rect.x,
          top: rect.y,
          width: rect.width,
          height: rect.height,
          cursor: 'move',
        }}
        onPointerDown={(event) => handleImageCropStart(event, 'move')}
        onPointerMove={handleImageCropMove}
        onPointerUp={handleImageCropEnd}
        onPointerCancel={handleImageCropEnd}
      >
        {handles.map(([handle, position]) => (
          <div
            key={handle}
            className={cn('absolute size-2.5 rounded-none border border-white bg-white', position)}
            onPointerDown={(event) => handleImageCropStart(event, 'resize', handle)}
            onPointerMove={handleImageCropMove}
            onPointerUp={handleImageCropEnd}
            onPointerCancel={handleImageCropEnd}
          />
        ))}
      </div>
    </div>
  )
}
