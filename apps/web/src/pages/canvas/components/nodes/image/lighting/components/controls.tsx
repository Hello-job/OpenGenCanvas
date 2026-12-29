import type { CSSProperties } from 'react'
import { X } from 'lucide-react'
import { Switch } from '@opengencanvas/ui/components/ui/beui/switch'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'

import { LIGHTING_TEMPERATURE_RANGE } from '@/pages/canvas/editor/image/lighting/default-values'
import { LIGHT_POSITION_PRESETS } from '@/pages/canvas/editor/image/lighting/constants'
import type {
  ImageLightingValues,
  LightPositionKey,
} from '@/pages/canvas/editor/image/lighting/types'

type SliderStyle = CSSProperties & {
  '--slider-value': string
}

type LightingControlsProps = {
  values: ImageLightingValues
  onBrightnessChange: (intensity: number) => void
  onColorTemperatureChange: (temperature: number) => void
  onPositionChange: (position: LightPositionKey) => void
  onRimLightChange: (enabled: boolean) => void
  onClose: () => void
}

export function LightingControls({
  values,
  onBrightnessChange,
  onColorTemperatureChange,
  onPositionChange,
  onRimLightChange,
  onClose,
}: LightingControlsProps) {
  const brightness = Math.round(values.intensity * 100)
  const sliderClass = [
    'h-8 min-w-0 flex-1 cursor-pointer appearance-none rounded-full bg-size-[100%_4px] bg-center bg-no-repeat outline-none focus-visible:ring-1 focus-visible:ring-contrast/50',
    '[&::-moz-range-thumb]:size-3.5 [&::-moz-range-thumb]:cursor-pointer [&::-moz-range-thumb]:rounded-full',
    '[&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:shadow-[0_1px_4px_rgba(0,0,0,0.45)]',
    '[&::-webkit-slider-thumb]:size-3.5 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:appearance-none',
    '[&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-0 [&::-webkit-slider-thumb]:bg-white',
    '[&::-webkit-slider-thumb]:shadow-[0_1px_4px_rgba(0,0,0,0.45)]',
  ].join(' ')
  const brightnessSliderStyle: SliderStyle = {
    '--slider-value': `${brightness}%`,
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5">
      <div className="flex h-8 shrink-0 items-center justify-between">
        <h2 className="m-0 text-sm leading-none font-medium text-contrast/90">打光</h2>
        <Button
          variant="ghost"
          size="sm"
          type="button"
          className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-soft transition-colors hover:bg-contrast/5 hover:text-contrast/70"
          aria-label="关闭打光设置"
          onClick={onClose}
        >
          <X className="size-3.5" />
        </Button>
      </div>

      <section className="flex h-8 shrink-0 items-center gap-2">
        <span className="w-7 shrink-0 text-sm text-soft">亮度</span>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={brightness}
            onChange={(event) => onBrightnessChange(Number(event.target.value) / 100)}
            className={`${sliderClass} bg-[linear-gradient(to_right,rgba(255,255,255,0.72)_0_var(--slider-value),rgba(255,255,255,0.12)_var(--slider-value)_100%)]`}
            style={brightnessSliderStyle}
            aria-label="亮度"
          />
          <output className="flex h-7 w-16 flex-none items-center justify-end gap-0.5 text-sm font-semibold whitespace-nowrap tabular-nums">
            {brightness}
            <span className="text-soft">%</span>
          </output>
        </div>
      </section>

      <section className="flex h-8 shrink-0 items-center gap-2">
        <span className="w-7 shrink-0 text-sm text-soft">色温</span>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <input
            type="range"
            min={LIGHTING_TEMPERATURE_RANGE.min}
            max={LIGHTING_TEMPERATURE_RANGE.max}
            step={LIGHTING_TEMPERATURE_RANGE.step}
            value={values.colorTemperature}
            onChange={(event) => onColorTemperatureChange(Number(event.target.value))}
            className={`${sliderClass} bg-[linear-gradient(to_right,#7c5425_0%,#d7a65c_36%,#d9e3e3_62%,#56777f_100%)]`}
            aria-label="色温"
          />
          <output className="flex h-7 w-16 flex-none items-center justify-end gap-0.5 text-sm font-semibold whitespace-nowrap tabular-nums">
            {values.colorTemperature} K
          </output>
        </div>
      </section>

      <section className="space-y-1.5">
        <span className="block text-sm leading-none font-semibold text-contrast/80">主光源</span>
        <div className="grid grid-cols-3 gap-1">
          {LIGHT_POSITION_PRESETS.map((position) => (
            <Button
              variant="ghost"
              size="sm"
              key={position.key}
              aria-pressed={values.activePosition === position.key}
              type="button"
              className={[
                'h-8 cursor-pointer rounded-[var(--radius-control)] border-0 px-1 text-sm font-semibold transition-colors',
                values.activePosition === position.key
                  ? 'bg-contrast/20 text-contrast'
                  : 'bg-contrast/[0.055] text-soft hover:bg-contrast/10 hover:text-contrast/65',
              ].join(' ')}
              onClick={() => onPositionChange(position.key)}
            >
              {position.label}
            </Button>
          ))}
        </div>
      </section>

      <section className="mt-0.5 flex items-center justify-between border-t border-contrast/[0.07] pt-1.5">
        <span className="flex items-center gap-1 text-sm font-semibold text-contrast/80">
          轮廓光
        </span>
        <Switch
          checked={values.rimLightEnabled}
          ariaLabel="轮廓光"
          onCheckedChange={onRimLightChange}
        />
      </section>
    </div>
  )
}
