import { useRef } from 'react'

export function DirectorTimelineResizeHandle({
  height,
  setHeight,
  panelId,
}: {
  height: number
  setHeight: (height: number) => void
  panelId: string
}) {
  const drag = useRef<{ y: number; height: number } | null>(null)
  const resize = (value: number) =>
    setHeight(Math.max(120, Math.min(Math.round(window.innerHeight * 0.65), value)))
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label="调整时间轴高度"
      aria-orientation="horizontal"
      aria-controls={panelId}
      aria-valuemin={120}
      aria-valuemax={Math.round(window.innerHeight * 0.65)}
      aria-valuenow={height}
      className="absolute inset-x-0 -top-1 z-20 h-2 cursor-row-resize touch-none focus-visible:bg-selection focus-visible:outline-none"
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = {
          y: event.clientY,
          height: event.currentTarget.parentElement?.getBoundingClientRect().height ?? height,
        }
      }}
      onPointerMove={(event) => {
        if (drag.current) resize(drag.current.height + drag.current.y - event.clientY)
      }}
      onLostPointerCapture={() => {
        drag.current = null
      }}
      onKeyDown={(event) => {
        const sizes: Record<string, number> = {
          ArrowUp: height + 16,
          ArrowDown: height - 16,
          Home: 120,
          End: window.innerHeight,
        }
        if (sizes[event.key] === undefined) return
        event.preventDefault()
        resize(sizes[event.key])
      }}
    />
  )
}
