import { useState, type PointerEvent } from 'react'
import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import { clampValue } from '../document/geometry'
import { hsvToRgb, parseColorToRgb, parseColorToRgba, rgbToHsv } from '../document/colors'

const inkColors = ['#ef4444', '#22c55e', '#3b82f6', '#f97316', '#facc15', '#ffffff']
const backgroundColors = [
  '#0b0d10',
  '#1f2937',
  '#111827',
  '#f97316',
  '#ef4444',
  '#22c55e',
  '#3b82f6',
  '#facc15',
  '#ffffff',
]

type ColorPickerProps = {
  value: string
  onChange: (value: string) => void
  onBeginDrag?: (pointerId: number) => void
  variant: 'background' | 'brush' | 'text' | 'shape'
}

export function ColorPicker({ value, onChange, onBeginDrag, variant }: ColorPickerProps) {
  const { t } = useI18n()
  const { r, g, b, a } = parseColorToRgba(value)
  const rgb = [r, g, b].join(', ')
  // 灰色和黑色无法反推出色相，保留本次拖动的 HSV 坐标。
  const [lastPick, setLastPick] = useState<{
    rgb: string
    h: number
    s: number
    v: number
  } | null>(null)
  const hsv = lastPick?.rgb === rgb ? lastPick : rgbToHsv({ r, g, b })
  const hueColor = `hsl(${hsv.h}, 100%, 50%)`
  function changeHsv(h: number, s: number, v: number) {
    const next = hsvToRgb(h, s, v)
    const channels = [next.r, next.g, next.b].join(', ')
    setLastPick({ rgb: channels, h, s, v })
    onChange(`rgba(${channels}, ${a})`)
  }
  function pickPoint(event: PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const s = Math.round(clampValue((event.clientX - rect.left) / rect.width, 0, 1) * 100)
    const v = Math.round((1 - clampValue((event.clientY - rect.top) / rect.height, 0, 1)) * 100)
    changeHsv(hsv.h, s, v)
  }
  const opacity = (
    <label className="block">
      <span className="mb-2 flex items-center justify-between text-soft">
        {t('canvas.imageEditor.opacity')}{' '}
        <span className="text-muted-foreground">{Math.round(a * 100)}%</span>
      </span>
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(a * 100)}
        aria-label={t('canvas.imageEditor.opacity')}
        onChange={(event) => onChange(`rgba(${rgb}, ${Number(event.target.value) / 100})`)}
        className="stroke-opacity-slider h-2 w-full appearance-none rounded-full bg-secondary"
        style={{
          background: `linear-gradient(90deg, rgba(${rgb}, 0), rgba(${rgb}, 1))`,
          ['--thumb-color' as string]: value,
        }}
      />
    </label>
  )
  return (
    <>
      {variant !== 'brush' && opacity}
      <div className="mt-3 text-muted-foreground">{t('canvas.imageEditor.presetColors')}</div>
      <div className="mt-2 grid grid-cols-6 gap-2">
        {(variant === 'background' ? backgroundColors : inkColors).map((color) => (
          <button
            key={color}
            type="button"
            aria-label={color}
            onClick={() => {
              const next = parseColorToRgb(color)
              setLastPick(null)
              onChange(`rgba(${next.r}, ${next.g}, ${next.b}, ${a})`)
            }}
            className="size-6 rounded-full border border-line"
            style={{ backgroundColor: color }}
          />
        ))}
      </div>
      <div className="mt-3 text-muted-foreground">{t('canvas.imageEditor.customColor')}</div>
      <div className="mt-2">
        <div
          className="relative h-36 w-full touch-none overflow-hidden rounded-navigation"
          style={{ background: hueColor }}
          onPointerDown={(event) => {
            onBeginDrag?.(event.pointerId)
            event.currentTarget.setPointerCapture(event.pointerId)
            pickPoint(event)
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) pickPoint(event)
          }}
        >
          <div className="absolute inset-0 bg-gradient-to-r from-white to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-t from-black to-transparent" />
          <div
            className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-md"
            style={{
              left: `${hsv.s}%`,
              top: `${100 - hsv.v}%`,
              backgroundColor: value,
            }}
          />
        </div>
        <input
          type="range"
          min={0}
          max={360}
          value={hsv.h}
          aria-label={t('canvas.imageEditor.customColor')}
          onChange={(event) => changeHsv(Number(event.target.value), hsv.s, hsv.v)}
          className="color-hue-slider mt-3 h-2 w-full appearance-none rounded-full"
          style={{ ['--thumb-color' as string]: hueColor }}
        />
      </div>
      {variant === 'brush' && <div className="mt-3">{opacity}</div>}
      {variant !== 'shape' && (
        <div className="mt-3 rounded-control border border-line bg-accent px-2 py-1 text-[11px] text-soft">
          {`rgba(${rgb}, ${Number(a.toFixed(2))})`}
        </div>
      )}
    </>
  )
}
