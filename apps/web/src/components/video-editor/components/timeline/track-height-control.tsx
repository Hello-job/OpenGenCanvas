import { useRef } from 'react'
import { useI18n } from '../../video-editor-context'

export function TrackHeightControl({
  index,
  height,
  min,
  onChange,
}: {
  index: number
  height: number
  min: number
  onChange: (height: number) => void
}) {
  const { t } = useI18n()
  const origin = useRef({ height: 0, y: 0 })
  const resize = (value: number) => onChange(Math.min(68, Math.max(min, Math.round(value))))
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={t('videoEditor.trackHeight', { index })}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={68}
      aria-valuenow={height}
      className="group absolute inset-x-2 -top-1 z-[1] flex h-2 cursor-ns-resize touch-none items-center justify-center focus-visible:ring-2 focus-visible:ring-primary"
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.focus({ preventScroll: true })
        origin.current = { height, y: e.clientY }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId))
          resize(origin.current.height + origin.current.y - e.clientY)
      }}
      onPointerCancel={() => resize(origin.current.height)}
      onKeyDown={(e) => {
        const values: Record<string, number> = {
          ArrowDown: height - 1,
          ArrowUp: height + 1,
          ArrowLeft: height - 1,
          ArrowRight: height + 1,
          Home: min,
          End: 68,
        }
        if (e.key in values) {
          e.preventDefault()
          e.stopPropagation()
          resize(values[e.key])
        }
      }}
    >
      <span className="h-0.5 w-full rounded-full group-hover:bg-muted-foreground group-focus-visible:bg-muted-foreground" />
    </div>
  )
}
