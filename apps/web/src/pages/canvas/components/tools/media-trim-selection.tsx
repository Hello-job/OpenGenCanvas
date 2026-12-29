import { useRef, type PointerEvent, type KeyboardEvent } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'

import {
  adjustMediaTrimRange,
  type MediaTrimHandle,
  type MediaTrimRange,
} from '@/lib/media/trim-range'

export function MediaTrimSelection({
  range,
  duration,
  snap,
  limits,
  disabled,
  onChange,
  onDragStart,
  onDragEnd,
}: {
  range: MediaTrimRange
  duration: number
  limits?: { min: number; max: number }
  snap: boolean
  disabled: boolean
  onChange: (range: MediaTrimRange, previewEnd?: boolean) => void
  onDragStart: () => void
  onDragEnd: () => void
}) {
  const track = useRef<HTMLDivElement>(null)
  const drag = useRef<{
    id: number
    x: number
    width: number
    range: MediaTrimRange
    handle: MediaTrimHandle
  } | null>(null)
  const start = (event: PointerEvent<HTMLButtonElement>, handle: MediaTrimHandle) => {
    event.preventDefault()
    event.stopPropagation()
    const width = track.current?.getBoundingClientRect().width ?? 0
    if (disabled || !width || event.button !== 0) return
    drag.current = {
      id: event.pointerId,
      x: event.clientX,
      width,
      range: [...range],
      handle,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    onDragStart()
  }
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const current = drag.current
    if (!current || current.id !== event.pointerId || disabled) return
    onChange(
      adjustMediaTrimRange(
        current.range,
        current.handle,
        ((event.clientX - current.x) / current.width) * duration,
        duration,
        snap,
        limits,
      ),
      current.handle === 'end',
    )
  }
  const finish = () => {
    if (!drag.current) return
    drag.current = null
    onDragEnd()
  }
  const end = (event: PointerEvent<HTMLButtonElement>) => {
    finish()
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId)
  }
  const key = (event: KeyboardEvent<HTMLButtonElement>, handle: MediaTrimHandle) => {
    const step = snap ? 1 : 0.01
    let delta: number
    if (event.key === 'ArrowLeft') delta = -(event.shiftKey ? 1 : step)
    else if (event.key === 'ArrowRight') delta = event.shiftKey ? 1 : step
    else if (event.key === 'Home') delta = -duration
    else if (event.key === 'End') delta = duration
    else return
    event.preventDefault()
    event.stopPropagation()
    onChange(adjustMediaTrimRange(range, handle, delta, duration, snap, limits), handle === 'end')
  }
  return (
    <div ref={track} className="absolute inset-0">
      <div
        className="absolute inset-y-0"
        style={{
          left: `${(range[0] / duration) * 100}%`,
          width: `${((range[1] - range[0]) / duration) * 100}%`,
        }}
      >
        {/* One continuous border joins the rails and handles without overlapping fills. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-x-2 inset-y-0 rounded-lg border-x-[16px] border-y-2 border-contrast/80"
        />
        <Button
          variant="ghost"
          disabled={disabled}
          aria-label={'移动裁剪片段'}
          className="group/trim-selection absolute inset-x-2 inset-y-0.5 h-auto w-auto cursor-grab touch-none rounded-none p-0 hover:bg-transparent active:cursor-grabbing active:bg-transparent"
          onPointerDown={(event) => start(event, 'move')}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          onLostPointerCapture={finish}
          onKeyDown={(event) => key(event, 'move')}
        >
          <span className="pointer-events-none rounded-lg bg-black/70 px-3 py-1 font-medium text-white tabular-nums group-hover/trim-selection:bg-black/85">
            {(range[1] - range[0]).toFixed(2)} 秒
          </span>
        </Button>
        {(['start', 'end'] as const).map((handle) => (
          <Button
            key={handle}
            variant="ghost"
            role="slider"
            aria-label={handle === 'start' ? '裁剪起点' : '裁剪终点'}
            aria-valuemin={
              handle === 'start'
                ? Math.max(0, range[1] - (limits?.max ?? duration))
                : range[0] + Math.min(limits?.min ?? 0.1, duration)
            }
            aria-valuemax={
              handle === 'start'
                ? range[1] - Math.min(limits?.min ?? 0.1, duration)
                : Math.min(duration, range[0] + (limits?.max ?? duration))
            }
            aria-valuenow={handle === 'start' ? range[0] : range[1]}
            disabled={disabled}
            className="group/trim-handle absolute inset-y-0 h-auto w-8 cursor-ew-resize touch-none rounded-none p-0 text-primary-foreground hover:bg-transparent focus-visible:ring-0 active:bg-transparent"
            style={handle === 'start' ? { left: -16 } : { right: -16 }}
            onPointerDown={(event) => start(event, handle)}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            onLostPointerCapture={finish}
            onKeyDown={(event) => key(event, handle)}
          >
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute inset-y-0 left-2 flex w-4 items-center justify-center group-focus-visible/trim-handle:outline-2 group-focus-visible/trim-handle:outline-white ${handle === 'start' ? 'rounded-l-ui-lg' : 'rounded-r-ui-lg'}`}
            >
              <span className="h-2 w-px rounded-full bg-current group-hover/trim-handle:h-3 group-active/trim-handle:h-3" />
            </span>
          </Button>
        ))}
      </div>
    </div>
  )
}
