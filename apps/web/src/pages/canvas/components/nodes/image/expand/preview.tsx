import { useRef } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { useInlineImageFrame } from '@/pages/canvas/hooks/use-inline-image-frame'
import {
  moveExpandImage,
  resizeExpandFrame,
  type ExpandCorner,
  type ImageSize,
} from '@/pages/canvas/editor/image/expand/geometry'
import type { ExpandFrame } from '@/pages/canvas/editor/image/operations'

export function ExpandPreview({
  nodeId,
  url,
  source,
  frame,
  disabled,
  onChange,
}: {
  nodeId: string
  url: string
  source: ImageSize
  frame: ExpandFrame
  disabled: boolean
  onChange: (frame: ExpandFrame) => void
}) {
  // Invalid numeric drafts remain visible for correction without hiding or distorting the source.
  const width = Math.max(source.width, Number.isFinite(frame.width) ? frame.width : 0, 1)
  const height = Math.max(source.height, Number.isFinite(frame.height) ? frame.height : 0, 1)
  const rect = useInlineImageFrame(nodeId, width / height)
  const drag = useRef<{
    id: number
    x: number
    y: number
    frame: ExpandFrame
    scale: number
    corner?: ExpandCorner
  } | null>(null)
  if (!rect) return null
  const start = (event: React.PointerEvent<HTMLButtonElement>, corner?: ExpandCorner) => {
    if (disabled) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      frame: { ...frame },
      scale: frame.width / rect.width,
      corner,
    }
  }
  const move = (event: React.PointerEvent<HTMLButtonElement>) => {
    const current = drag.current
    if (!current || current.id !== event.pointerId || disabled) return
    const dx = (event.clientX - current.x) * current.scale,
      dy = (event.clientY - current.y) * current.scale
    onChange(
      current.corner
        ? resizeExpandFrame(current.frame, source, current.corner, dx, dy)
        : moveExpandImage(current.frame, source, dx, dy),
    )
  }
  const stop = () => {
    drag.current = null
  }
  const key = (event: React.KeyboardEvent<HTMLButtonElement>, corner?: ExpandCorner) => {
    const direction = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }[event.key]
    if (!direction || disabled) return
    event.preventDefault()
    event.stopPropagation()
    const step = event.shiftKey ? 10 : 1
    onChange(
      corner
        ? resizeExpandFrame(frame, source, corner, direction[0] * step, direction[1] * step)
        : moveExpandImage(frame, source, direction[0] * step, direction[1] * step),
    )
  }
  return (
    <div
      aria-label="扩图选区"
      className="pointer-events-auto fixed overflow-visible rounded-lg border border-dashed border-contrast/70 bg-surface-raised"
      style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
    >
      <Button
        aria-label="移动原图"
        disabled={disabled}
        onPointerDown={(event) => start(event)}
        onPointerMove={move}
        onPointerUp={stop}
        onPointerCancel={stop}
        onKeyDown={(event) => key(event)}
        className="absolute min-h-0 min-w-0 cursor-move touch-none rounded-none p-0 focus-visible:ring-1 focus-visible:ring-contrast/50"
        style={{
          left: `${(Math.max(0, Math.min(frame.x, width - source.width)) / width) * 100}%`,
          top: `${(Math.max(0, Math.min(frame.y, height - source.height)) / height) * 100}%`,
          width: `${(source.width / width) * 100}%`,
          height: `${(source.height / height) * 100}%`,
        }}
      >
        <img
          src={url}
          alt="扩图原图"
          draggable={false}
          className="pointer-events-none size-full object-fill"
        />
      </Button>
      {(['tl', 'tr', 'bl', 'br'] as const).map((corner) => (
        <Button
          key={corner}
          aria-label={`调整${{ tl: '左上', tr: '右上', bl: '左下', br: '右下' }[corner]}扩图边框`}
          disabled={disabled}
          className="absolute grid size-8 touch-none place-items-center rounded-full bg-transparent p-0"
          style={{
            left: corner.includes('l') ? -16 : undefined,
            right: corner.includes('r') ? -16 : undefined,
            top: corner.includes('t') ? -16 : undefined,
            bottom: corner.includes('b') ? -16 : undefined,
            cursor: corner === 'tl' || corner === 'br' ? 'nwse-resize' : 'nesw-resize',
          }}
          onPointerDown={(event) => start(event, corner)}
          onPointerMove={move}
          onPointerUp={stop}
          onPointerCancel={stop}
          onKeyDown={(event) => key(event, corner)}
        >
          <span className="size-2 rounded-sm bg-white" />
        </Button>
      ))}
    </div>
  )
}
