import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { RotateCcw } from 'lucide-react'

import {
  BEAM_CONFIG,
  LIGHT_POSITION_PRESETS,
  SPHERE_RADIUS,
} from '@/pages/canvas/editor/image/lighting/constants'
import { DEFAULT_IMAGE_LIGHTING_VALUES } from '@/pages/canvas/editor/image/lighting/default-values'
import type {
  ImageLightingValues,
  LightPositionKey,
  LightSphereViewMode,
  Vector3Like,
} from '@/pages/canvas/editor/image/lighting/types'
import { colorTemperatureToHex } from '@/pages/canvas/editor/image/lighting/utils/color-temperature'
import { sphericalPoint } from '@/pages/canvas/editor/image/lighting/utils/geometry'
import { resolveLightPositionPresetKey } from '@/pages/canvas/editor/image/lighting/utils/position-preset'
import { LightingControls } from './controls'
import LightSphere from './light-sphere'

type ImageLightingPanelProps = {
  open: boolean
  sourceImageUrl: string
  values: ImageLightingValues
  onChange: (values: ImageLightingValues) => void
  onClose: () => void
}

function positionsEqual(left: Vector3Like, right: Vector3Like) {
  return (
    Math.abs(left.x - right.x) < 0.002 &&
    Math.abs(left.y - right.y) < 0.002 &&
    Math.abs(left.z - right.z) < 0.002
  )
}

export function ImageLightingPanel({
  open,
  sourceImageUrl,
  values,
  onChange,
  onClose,
}: ImageLightingPanelProps) {
  if (!open) return null

  const update = (patch: Partial<ImageLightingValues>) => onChange({ ...values, ...patch })
  const handlePositionChange = (positionKey: LightPositionKey) => {
    const preset = LIGHT_POSITION_PRESETS.find((position) => position.key === positionKey)
    if (!preset) return
    const position = sphericalPoint(preset.lat, preset.lon, SPHERE_RADIUS)
    update({
      activePosition: positionKey,
      position: { x: position.x, y: position.y, z: position.z },
    })
  }
  const viewButtonClass = (mode: LightSphereViewMode) =>
    [
      'h-8 min-w-0 px-2 whitespace-nowrap cursor-pointer rounded-[var(--radius-control)] border-0 bg-transparent text-sm font-semibold leading-none',
      'text-soft transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-contrast/25',
      values.viewMode === mode ? 'bg-contrast/15 text-contrast/90' : '',
    ].join(' ')

  return (
    <div
      className="nodrag min-h-[280px] w-[480px] max-w-[calc(100vw-24px)] overflow-hidden bg-panel text-contrast"
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="grid min-h-[280px] w-full grid-cols-[minmax(0,1fr)_240px] max-[504px]:grid-cols-1">
        <div className="relative min-h-[240px] overflow-hidden bg-field">
          <div
            className="absolute top-3 left-1/2 z-[4] grid h-10 w-[132px] -translate-x-1/2 grid-cols-2 gap-0.5 rounded-[var(--radius-navigation)] bg-black/20 p-1"
            aria-label="预览视角"
          >
            <Button
              variant="ghost"
              size="sm"
              type="button"
              className={viewButtonClass('perspective')}
              aria-pressed={values.viewMode === 'perspective'}
              onClick={() => update({ viewMode: 'perspective' })}
            >
              透视
            </Button>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              className={viewButtonClass('front')}
              aria-pressed={values.viewMode === 'front'}
              onClick={() => update({ viewMode: 'front' })}
            >
              正面
            </Button>
          </div>
          <div
            className="absolute top-[52px] left-1/2 size-[180px] -translate-x-1/2 overflow-hidden rounded-full outline-none focus-visible:ring-1 focus-visible:ring-contrast/50"
            role="slider"
            tabIndex={0}
            aria-label="光源方向"
            aria-valuemin={-180}
            aria-valuemax={180}
            aria-valuenow={Math.round(
              (Math.atan2(values.position.z, values.position.x) * 180) / Math.PI,
            )}
            aria-valuetext={`经度 ${Math.round((Math.atan2(values.position.z, values.position.x) * 180) / Math.PI)} 度，纬度 ${Math.round((Math.asin(values.position.y / SPHERE_RADIUS) * 180) / Math.PI)} 度`}
            onKeyDown={(event) => {
              if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
              event.preventDefault()
              const step = event.shiftKey ? 30 : 10
              const lon =
                (Math.atan2(values.position.z, values.position.x) * 180) / Math.PI +
                (event.key === 'ArrowLeft' ? step : event.key === 'ArrowRight' ? -step : 0)
              const lat = Math.max(
                -90,
                Math.min(
                  90,
                  (Math.asin(Math.max(-1, Math.min(1, values.position.y / SPHERE_RADIUS))) * 180) /
                    Math.PI +
                    (event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0),
                ),
              )
              const point = sphericalPoint(lat, lon, SPHERE_RADIUS)
              update({
                position: { x: point.x, y: point.y, z: point.z },
                activePosition: resolveLightPositionPresetKey(point),
              })
            }}
          >
            <LightSphere
              imageUrl={sourceImageUrl}
              color={colorTemperatureToHex(values.colorTemperature)}
              spread={BEAM_CONFIG.spread}
              intensity={values.intensity}
              glowRadius={BEAM_CONFIG.glowRadius}
              glowIntensity={BEAM_CONFIG.glowIntensity}
              baseLineOpacity={BEAM_CONFIG.baseLineOpacity}
              sphereRadius={SPHERE_RADIUS}
              viewMode={values.viewMode}
              targetPosition={values.position}
              onLightSettle={(position) => {
                const activePosition = resolveLightPositionPresetKey(position)
                if (
                  positionsEqual(position, values.position) &&
                  activePosition === values.activePosition
                ) {
                  return
                }
                update({ position, activePosition })
              }}
            />
          </div>
          <div className="absolute inset-x-0 bottom-3 flex items-center justify-center">
            <Button
              variant="ghost"
              size="sm"
              type="button"
              className="absolute right-3 inline-flex items-center gap-1 rounded-[var(--radius-control)] px-1.5 py-1 text-sm text-soft transition-colors hover:bg-contrast/5 hover:text-soft"
              onClick={() => onChange({ ...values, ...DEFAULT_IMAGE_LIGHTING_VALUES })}
            >
              <RotateCcw className="size-3.5" />
              重置
            </Button>
          </div>
        </div>
        <aside className="flex min-h-0 flex-col border-l border-contrast/[0.06] bg-panel px-3 pt-2.5 pb-2.5">
          <LightingControls
            values={values}
            onBrightnessChange={(intensity) => update({ intensity })}
            onColorTemperatureChange={(colorTemperature) => update({ colorTemperature })}
            onPositionChange={handlePositionChange}
            onRimLightChange={(rimLightEnabled) => update({ rimLightEnabled })}
            onClose={onClose}
          />
        </aside>
      </div>
    </div>
  )
}
