import { useDirectorDeskSessionStore as session } from '@/pages/canvas/director/store/director-session'

export function DirectorTimelineRuler({
  duration,
  pixelsPerSecond,
  seconds,
  fps,
  frames,
  disabled,
}: {
  duration: number
  pixelsPerSecond: number
  fps: number
  frames: boolean
  seconds: number
  disabled: boolean
}) {
  const progress = session((s) => s.motionProgress)
  const step = Math.max(1, Math.ceil(48 / pixelsPerSecond))
  const seek = (x: number, left: number) =>
    session.getState().setMotionProgress((x - left) / pixelsPerSecond / duration)
  return (
    <div
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="时间轴标尺"
      aria-valuemin={0}
      aria-valuemax={duration}
      aria-valuenow={Number((progress * duration).toFixed(2))}
      aria-disabled={disabled}
      className="relative h-8 shrink-0 cursor-crosshair touch-none border-b border-border bg-workspace focus-visible:outline-1 focus-visible:outline-soft"
      style={{ width: seconds * pixelsPerSecond }}
      onPointerDown={(event) => {
        if (disabled || event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        seek(event.clientX, event.currentTarget.getBoundingClientRect().left)
      }}
      onPointerMove={(event) => {
        if (!disabled && event.currentTarget.hasPointerCapture(event.pointerId))
          seek(event.clientX, event.currentTarget.getBoundingClientRect().left)
      }}
      onKeyDown={(event) => {
        if (disabled) return
        const frame = 1 / fps / duration
        const positions: Record<string, number> = {
          ArrowRight: progress + frame,
          ArrowLeft: progress - frame,
          Home: 0,
          End: 1,
        }
        if (positions[event.key] === undefined) return
        event.preventDefault()
        session.getState().setMotionProgress(positions[event.key])
      }}
    >
      {Array.from({ length: Math.ceil(seconds / step) }, (_, index) => index * step).map(
        (second) => (
          <span
            key={second}
            className="pointer-events-none absolute bottom-0 border-l border-border pl-1 text-sm text-muted-foreground tabular-nums"
            style={{ left: second * pixelsPerSecond }}
          >
            {frames ? second * fps + 'f' : second + 's'}
          </span>
        ),
      )}
      <span
        className="pointer-events-none absolute inset-y-0 w-px bg-primary"
        style={{ left: progress * duration * pixelsPerSecond }}
      />
    </div>
  )
}
