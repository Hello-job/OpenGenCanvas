import { useRef } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { useInlineImageFrame } from '@/pages/canvas/hooks/use-inline-image-frame'

export function LayerSelection({
  nodeId,
  ratio,
  boxes,
  disabled,
  onChange,
  onBegin,
}: {
  nodeId: string
  ratio: number
  boxes: number[][]
  disabled: boolean
  onChange: (value: number[][]) => void
  onBegin?: () => void
}) {
  const rect = useInlineImageFrame(nodeId, ratio)
  const drag = useRef<{
    id: number
    x: number
    y: number
    index: number
    box: number[]
    resize: boolean
  } | null>(null)
  if (!rect) return null
  const point = (event: React.PointerEvent) => [
    Math.round(Math.max(0, Math.min(1000, ((event.clientX - rect.left) / rect.width) * 1000))),
    Math.round(Math.max(0, Math.min(1000, ((event.clientY - rect.top) / rect.height) * 1000))),
  ]
  const start = (event: React.PointerEvent<HTMLButtonElement>, index = -1, resize = false) => {
    if (disabled || (index < 0 && boxes.length >= 16)) return
    onBegin?.()
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    const p = point(event),
      x = Math.min(999, p[0]),
      y = Math.min(999, p[1])
    drag.current = {
      id: event.pointerId,
      x,
      y,
      index: index < 0 ? boxes.length : index,
      box: index < 0 ? [x, y, x + 1, y + 1] : [...boxes[index]],
      resize,
    }
    if (index < 0) onChange([...boxes, [x, y, Math.min(1000, x + 1), Math.min(1000, y + 1)]])
  }
  const move = (event: React.PointerEvent<HTMLButtonElement>) => {
    const d = drag.current
    if (!d || d.id !== event.pointerId) return
    const [x, y] = point(event),
      dx = x - d.x,
      dy = y - d.y
    let next: number[]
    if (d.resize) next = [d.box[0], d.box[1], Math.max(d.box[0] + 1, x), Math.max(d.box[1] + 1, y)]
    else if (d.box[2] - d.box[0] === 1 && d.box[3] - d.box[1] === 1)
      next = [Math.min(d.x, x), Math.min(d.y, y), Math.max(d.x + 1, x), Math.max(d.y + 1, y)]
    else {
      const mx = Math.max(-d.box[0], Math.min(1000 - d.box[2], dx)),
        my = Math.max(-d.box[1], Math.min(1000 - d.box[3], dy))
      next = [d.box[0] + mx, d.box[1] + my, d.box[2] + mx, d.box[3] + my]
    }
    onChange(boxes.map((b, i) => (i === d.index ? next : b)))
  }
  const key = (event: React.KeyboardEvent<HTMLButtonElement>, index: number, resize = false) => {
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault()
      onBegin?.()
      onChange(boxes.filter((_, i) => i !== index))
      return
    }
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      event.key
    ]
    if (!delta) return
    event.preventDefault()
    const step = event.shiftKey ? 10 : 1,
      b = boxes[index],
      dx = delta[0] * step,
      dy = delta[1] * step
    onBegin?.()
    const next = resize
      ? [
          b[0],
          b[1],
          Math.max(b[0] + 1, Math.min(1000, b[2] + dx)),
          Math.max(b[1] + 1, Math.min(1000, b[3] + dy)),
        ]
      : [
          Math.max(0, Math.min(1000 - (b[2] - b[0]), b[0] + dx)),
          Math.max(0, Math.min(1000 - (b[3] - b[1]), b[1] + dy)),
          0,
          0,
        ]
    if (!resize) {
      next[2] = next[0] + b[2] - b[0]
      next[3] = next[1] + b[3] - b[1]
    }
    onChange(boxes.map((v, i) => (i === index ? next : v)))
  }
  return (
    <div className="pointer-events-auto fixed" style={rect}>
      <Button
        aria-label="框选分层区域"
        disabled={disabled}
        className="absolute inset-0 size-full touch-none rounded-none bg-transparent p-0 hover:bg-transparent"
        onPointerDown={(event) => start(event)}
        onPointerMove={move}
        onPointerUp={() => {
          drag.current = null
        }}
        onPointerCancel={() => {
          drag.current = null
        }}
      />
      {boxes.map((b, i) => (
        <div
          key={i}
          className="pointer-events-none absolute border border-contrast/80 bg-contrast/10"
          style={{
            left: `${b[0] / 10}%`,
            top: `${b[1] / 10}%`,
            width: `${(b[2] - b[0]) / 10}%`,
            height: `${(b[3] - b[1]) / 10}%`,
          }}
        >
          {['-top-1 -left-1', '-top-1 -right-1', '-bottom-1 -left-1', '-bottom-1 -right-1'].map(
            (c) => (
              <span
                key={c}
                aria-hidden
                className={'absolute size-2 border border-white bg-surface ' + c}
              />
            ),
          )}
          <Button
            aria-label={`移动选区 ${i + 1}`}
            disabled={disabled}
            className="pointer-events-auto absolute inset-0 size-full touch-none rounded-none bg-transparent p-0 hover:bg-transparent"
            onPointerDown={(event) => start(event, i)}
            onPointerMove={move}
            onPointerUp={() => {
              drag.current = null
            }}
            onKeyDown={(event) => key(event, i)}
          />
          <Button
            aria-label={`调整选区 ${i + 1}`}
            disabled={disabled}
            className="pointer-events-auto absolute -right-4 -bottom-4 grid size-8 touch-none place-items-center bg-transparent p-0"
            onPointerDown={(event) => start(event, i, true)}
            onPointerMove={move}
            onPointerUp={() => {
              drag.current = null
            }}
            onKeyDown={(event) => key(event, i, true)}
          >
            <span className="size-2 bg-white" />
          </Button>
        </div>
      ))}
    </div>
  )
}
