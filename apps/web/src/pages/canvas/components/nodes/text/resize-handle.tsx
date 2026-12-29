import { useRef, type PointerEvent } from 'react'
import { useReactFlow } from '@xyflow/react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { CanvasNode } from '@/pages/canvas/editor/document'

type Size = NonNullable<CanvasNode['size']>
const clamp = (value: number) => Math.round(Math.max(32, Math.min(4096, value)))

export function TextResizeHandle({
  size,
  selected,
  resizing,
  onStart,
  onPreview,
  onCommit,
}: {
  size: Size
  selected: boolean
  resizing: boolean
  onStart: () => void
  onPreview: (size?: Size) => void
  onCommit: (size: Size) => void
}) {
  const { screenToFlowPosition } = useReactFlow()
  const drag = useRef<{ id: number; x: number; y: number; size: Size } | null>(null)
  const point = (event: PointerEvent<HTMLButtonElement>) =>
    screenToFlowPosition({ x: event.clientX, y: event.clientY }, { snapToGrid: false })
  const nextSize = (event: PointerEvent<HTMLButtonElement>) => {
    const start = drag.current
    if (!start || event.pointerId !== start.id) return
    const { x, y } = point(event)
    return {
      width: clamp(start.size.width + x - start.x),
      height: clamp(start.size.height + y - start.y),
    }
  }
  const cancel = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.pointerId !== drag.current?.id) return
    drag.current = null
    onPreview()
  }
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="调整文本节点大小，使用方向键"
      data-canvas-controls
      className={cn(
        'nodrag nopan invisible absolute -right-4 -bottom-4 z-20 size-10 touch-none rounded-lg bg-transparent p-0 text-foreground select-none',
        'cursor-nwse-resize group-focus-within/flow-node:visible group-focus-within/node:visible group-hover/node:visible hover:bg-transparent active:bg-transparent',
        (selected || resizing) && 'visible',
      )}
      onPointerDown={(event) => {
        if (event.button !== 0 || drag.current) return
        event.stopPropagation()
        drag.current = { ...point(event), size, id: event.pointerId }
        event.currentTarget.setPointerCapture(event.pointerId)
        onStart()
        onPreview(size)
      }}
      onPointerMove={(event) => {
        const value = nextSize(event)
        if (value) onPreview(value)
      }}
      onPointerUp={(event) => {
        const initial = drag.current?.size
        const value = nextSize(event)
        if (!value || !initial) return
        event.stopPropagation()
        cancel(event)
        if (initial.width !== size.width || initial.height !== size.height) return
        if (value.width !== size.width || value.height !== size.height) onCommit(value)
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 32 : 8
        const dx = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0
        const dy = event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0
        if (!dx && !dy) return
        event.preventDefault()
        event.stopPropagation()
        onStart()
        onCommit({ width: clamp(size.width + dx), height: clamp(size.height + dy) })
      }}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute right-0 bottom-0 size-5 rounded-br-[20px] border-r-[2.5px] border-b-[2.5px] border-current"
      />
    </Button>
  )
}
