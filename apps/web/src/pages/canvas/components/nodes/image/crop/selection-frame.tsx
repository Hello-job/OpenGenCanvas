import { useEffect, useId, type HTMLAttributes } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { imageToolLabel as t } from '@/pages/canvas/components/nodes/image/tool-labels'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { CropFrameController } from '@/pages/canvas/hooks/use-canvas-crop-frame'
import type { CropSize } from '@/pages/canvas/editor/image/crop/geometry'

const handles = [
  {
    id: 'tl',
    position: 'left-0 top-0 origin-top-left',
    cursor: 'cursor-nwse-resize',
    shape: 'left-0 top-0 size-3 border-l-2 border-t-2',
  },
  {
    id: 'tm',
    position: 'left-1/2 top-0 origin-top -translate-x-1/2',
    cursor: 'cursor-ns-resize',
    shape: 'left-1/2 top-0 h-0.5 w-4 -translate-x-1/2 bg-current',
  },
  {
    id: 'tr',
    position: 'right-0 top-0 origin-top-right',
    cursor: 'cursor-nesw-resize',
    shape: 'right-0 top-0 size-3 border-r-2 border-t-2',
  },
  {
    id: 'ml',
    position: 'left-0 top-1/2 origin-left -translate-y-1/2',
    cursor: 'cursor-ew-resize',
    shape: 'left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 bg-current',
  },
  {
    id: 'mr',
    position: 'right-0 top-1/2 origin-right -translate-y-1/2',
    cursor: 'cursor-ew-resize',
    shape: 'right-0 top-1/2 h-4 w-0.5 -translate-y-1/2 bg-current',
  },
  {
    id: 'bl',
    position: 'bottom-0 left-0 origin-bottom-left',
    cursor: 'cursor-nesw-resize',
    shape: 'bottom-0 left-0 size-3 border-b-2 border-l-2',
  },
  {
    id: 'bm',
    position: 'bottom-0 left-1/2 origin-bottom -translate-x-1/2',
    cursor: 'cursor-ns-resize',
    shape: 'bottom-0 left-1/2 h-0.5 w-4 -translate-x-1/2 bg-current',
  },
  {
    id: 'br',
    position: 'bottom-0 right-0 origin-bottom-right',
    cursor: 'cursor-nwse-resize',
    shape: 'bottom-0 right-0 size-3 border-b-2 border-r-2',
  },
] as const

export function CropSelectionFrame({
  controller,
  bounds,
  disabled = false,
  focusOnMount = false,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & {
  controller: CropFrameController
  bounds: CropSize
  disabled?: boolean
  focusOnMount?: boolean
}) {
  const maskId = useId()
  const { frame, surface } = controller
  useEffect(() => {
    if (focusOnMount) surface.current?.querySelector<HTMLButtonElement>('[data-crop-move]')?.focus()
  }, [focusOnMount, surface])
  return (
    <div
      {...props}
      ref={surface}
      data-crop-selection
      role="group"
      aria-label={t('canvas.crop.selectionInstructions')}
      aria-disabled={disabled}
      className="absolute inset-0 touch-none"
      onPointerDown={controller.onPointerDown}
      onPointerMove={controller.onPointerMove}
      onPointerUp={controller.onPointerUp}
      onPointerCancel={controller.cancelGesture}
      onLostPointerCapture={controller.cancelGesture}
    >
      {children}
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full"
        viewBox={`0 0 ${bounds.width} ${bounds.height}`}
        preserveAspectRatio="none"
      >
        <defs>
          <mask id={maskId}>
            <rect width={bounds.width} height={bounds.height} fill="white" />
            <rect
              x={frame.left}
              y={frame.top}
              width={frame.width}
              height={frame.height}
              fill="black"
            />
          </mask>
        </defs>
        <rect
          width={bounds.width}
          height={bounds.height}
          fill="rgb(0 0 0 / 70%)"
          mask={`url(#${maskId})`}
        />
      </svg>
      <div
        data-crop-frame
        className="absolute cursor-move border border-foreground focus-within:border-contrast"
        style={{
          left: `${(frame.left / bounds.width) * 100}%`,
          top: `${(frame.top / bounds.height) * 100}%`,
          width: `${(frame.width / bounds.width) * 100}%`,
          height: `${(frame.height / bounds.height) * 100}%`,
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3"
        >
          {Array.from({ length: 9 }, (_, index) => (
            <span
              key={index}
              className={cn(
                index % 3 < 2 && 'border-r border-foreground/30',
                index < 6 && 'border-b border-foreground/30',
              )}
            />
          ))}
        </div>
        <Button
          variant="ghost"
          data-crop-move
          disabled={disabled}
          aria-label={t('canvas.crop.selectionInstructions')}
          className="absolute inset-0 h-full w-full cursor-move rounded-none bg-transparent p-0 hover:bg-transparent"
          onKeyDown={controller.onKeyDown}
        />
        {handles.map((handle) => (
          <Button
            key={handle.id}
            variant="ghost"
            disabled={disabled}
            aria-label={t(`canvas.crop.resizeHandle.${handle.id}`)}
            data-crop-resize-handle={handle.id}
            onKeyDown={controller.onKeyDown}
            className={cn(
              'absolute size-8 rounded-none p-0 text-foreground hover:bg-field/50 active:bg-surface-hover/50',
              handle.position,
              handle.cursor,
            )}
          >
            <span
              aria-hidden="true"
              className={cn('pointer-events-none absolute border-current', handle.shape)}
            />
          </Button>
        ))}
      </div>
    </div>
  )
}
