import type { ImageLightingValues } from './types'

export const LIGHTING_TEMPERATURE_RANGE = {
  min: 2500,
  max: 10000,
  step: 100,
} as const

export const DEFAULT_IMAGE_LIGHTING_VALUES: ImageLightingValues = {
  position: { x: 0, y: 0, z: 2.45 },
  intensity: 0.5,
  colorTemperature: 5600,
  activePosition: 'front',
  viewMode: 'perspective',
  rimLightEnabled: true,
}
