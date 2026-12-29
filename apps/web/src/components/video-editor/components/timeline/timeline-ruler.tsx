import type { Ref } from 'react'
import { EDIT_FRAME_RATE, formatClock } from '../../utils/timeline'
import { cn } from '@opengencanvas/ui/lib/utils'

export function TimelineRuler({
  zoom,
  start,
  end,
  frameRate = EDIT_FRAME_RATE,
  playheadLabelRef,
}: {
  zoom: number
  start: number
  end: number
  frameRate?: number
  playheadLabelRef: Ref<HTMLSpanElement>
}) {
  const gap = 96 / zoom
  const frames = [1, 2, 5, 10, 15].find((n) => n / frameRate >= gap)
  const step = frames
    ? frames / frameRate
    : ([1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600].find((n) => n >= gap) ??
      3600 * Math.ceil(gap / 3600))
  const first = Math.floor(start / step)
  const last = Math.floor(end / step)
  const divisions = Math.min(5, Math.round(step * frameRate))
  const label = (tick: number) => {
    const frame = Math.round(tick * frameRate)
    return frame % frameRate ? `${frame % frameRate}f` : formatClock(frame / frameRate)
  }
  return (
    <span
      aria-hidden
      className="pointer-events-auto sticky top-0 z-[8] row-start-1 h-[26px] bg-surface text-[0.625rem]/[14px] text-muted-foreground tabular-nums group-focus-visible/playhead:ring-2 group-focus-visible/playhead:ring-inset group-focus-visible/playhead:ring-primary"
    >
      {Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => {
        const tick = (first + i) * step
        const text = label(tick)
        return (
          <span
            key={first + i}
            className="pointer-events-none absolute top-1.5"
            style={{ left: tick * zoom }}
          >
            <span className={cn('absolute whitespace-nowrap', tick > 0 && '-translate-x-1/2')}>
              {text}
            </span>
            {Array.from({ length: divisions - 1 }, (_, j) => {
              const offset = ((j + 1) * step * zoom) / divisions
              if (
                offset < 10 + text.length * (tick === 0 ? 6.4 : 3.2) ||
                step * zoom - offset < 10 + label(tick + step).length * 3.2
              )
                return null
              return (
                <i
                  key={j}
                  className="absolute top-[5.5px] size-[3px] -translate-x-1/2 rounded-full bg-border-strong"
                  style={{ left: offset }}
                />
              )
            })}
          </span>
        )
      })}
      <span
        ref={playheadLabelRef}
        data-playhead-label
        className="absolute top-[5px] left-0 cursor-ew-resize rounded-[6px] bg-foreground px-1 py-0.5 text-[0.5625rem]/[14px] font-medium text-background"
      />
    </span>
  )
}
