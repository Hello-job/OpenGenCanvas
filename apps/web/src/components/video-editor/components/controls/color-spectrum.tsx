import { useRef, useState, type PointerEvent } from 'react'
import { hsvToRgb, rgbToHsv } from '@/components/video-editor/utils/color'
import './color-spectrum.css'

type RGB = ReturnType<typeof hsvToRgb>

export function ColorSpectrum({
  color,
  label,
  onChange,
  onBeginDrag,
  onEndDrag,
}: {
  color: RGB
  label: string
  onChange: (color: RGB) => void
  onBeginDrag?: (pointerId: number) => void
  onEndDrag?: (cancel: boolean) => void
}) {
  const rgb = [color.r, color.g, color.b].join(', ')
  // 灰色和黑色无法反推出色相，保留本次拖动的 HSV 坐标。
  const [lastPick, setLastPick] = useState<{
    rgb: string
    h: number
    s: number
    v: number
  } | null>(null)
  const hsv = lastPick?.rgb === rgb ? lastPick : rgbToHsv(color)
  const hueColor = `hsl(${hsv.h}, 100%, 50%)`
  const active = useRef<number | undefined>(undefined)
  function changeHsv(h: number, s: number, v: number) {
    const next = hsvToRgb(h, s, v)
    setLastPick({ rgb: [next.r, next.g, next.b].join(', '), h, s, v })
    onChange(next)
  }
  function pickPoint(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const s = Math.round(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)) * 100)
    const v = Math.round(
      Math.min(1, Math.max(0, 1 - (event.clientY - rect.top) / rect.height)) * 100,
    )
    changeHsv(hsv.h, s, v)
  }
  function begin(event: PointerEvent<HTMLElement>) {
    active.current = event.pointerId
    onBeginDrag?.(event.pointerId)
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function finish(event: PointerEvent<HTMLElement>) {
    if (event.pointerId !== active.current) return
    active.current = undefined
    onEndDrag?.(event.type === 'pointercancel')
  }
  const end = {
    onPointerUp: finish,
    onPointerCancel: finish,
    onLostPointerCapture: finish,
  }
  return (
    <>
      <div
        role="slider"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv.s)}
        aria-valuetext={[Math.round(hsv.s) + '%', Math.round(hsv.v) + '%'].join(', ')}
        aria-label={label}
        tabIndex={0}
        className="relative h-36 w-full touch-none overflow-hidden rounded-xl focus-visible:outline-2 focus-visible:outline-primary"
        style={{ background: hueColor }}
        onPointerDown={(e) => {
          begin(e)
          pickPoint(e)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) pickPoint(e)
        }}
        {...end}
        onKeyDown={(e) => {
          const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'),
            dy = Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown')
          if (!dx && !dy) return
          e.stopPropagation()
          e.preventDefault()
          changeHsv(
            hsv.h,
            Math.min(100, Math.max(0, hsv.s + dx)),
            Math.min(100, Math.max(0, hsv.v + dy)),
          )
        }}
      >
        <div className="absolute inset-0 bg-gradient-to-r from-white to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-t from-black to-transparent" />
        <div
          className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-md"
          style={{
            left: hsv.s + '%',
            top: 100 - hsv.v + '%',
            backgroundColor: `rgb(${rgb})`,
          }}
        />
      </div>
      <input
        type="range"
        min={0}
        max={360}
        value={hsv.h}
        aria-label={label}
        onPointerDown={onEndDrag ? begin : undefined}
        {...end}
        onChange={(e) => changeHsv(Number(e.target.value), hsv.s, hsv.v)}
        className="ui-color-spectrum-hue mt-3 h-2 w-full appearance-none rounded-full"
        style={{ ['--thumb-color' as string]: hueColor }}
      />
    </>
  )
}
