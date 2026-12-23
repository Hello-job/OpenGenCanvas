import { LIGHTING_TEMPERATURE_RANGE } from '../default-values'
import type {
  ImageLightingInitialLatent,
  ImageLightingRequest,
  ImageLightingValues,
  LightPositionKey,
  LightingAnglePreset,
  Vector3Like,
} from '../types'

const AXIS_ACTIVATION_THRESHOLD = 0.32
const DEFAULT_RIM_PRESET: LightingAnglePreset = 'top_back_45'

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function getDominantDirection(position: Vector3Like): LightingAnglePreset {
  const horizontalMagnitude = Math.abs(position.x)
  const verticalMagnitude = Math.abs(position.y)
  const depthMagnitude = Math.abs(position.z)

  if (verticalMagnitude >= horizontalMagnitude && verticalMagnitude >= depthMagnitude) {
    return position.y >= 0 ? 'top' : 'bottom'
  }
  if (depthMagnitude >= horizontalMagnitude) {
    return position.z >= 0 ? 'front' : 'back'
  }
  return position.x >= 0 ? 'right' : 'left'
}

export function mapLightPositionToAnglePreset(
  values: Pick<ImageLightingValues, 'activePosition' | 'position'>,
): LightingAnglePreset {
  if (values.activePosition) return values.activePosition

  const length = Math.hypot(values.position.x, values.position.y, values.position.z)
  if (length < Number.EPSILON) return 'front'

  const normalized = {
    x: values.position.x / length,
    y: values.position.y / length,
    z: values.position.z / length,
  }
  const directions = [
    Math.abs(normalized.y) >= AXIS_ACTIVATION_THRESHOLD
      ? normalized.y >= 0
        ? 'top'
        : 'bottom'
      : null,
    Math.abs(normalized.z) >= AXIS_ACTIVATION_THRESHOLD
      ? normalized.z >= 0
        ? 'front'
        : 'back'
      : null,
    Math.abs(normalized.x) >= AXIS_ACTIVATION_THRESHOLD
      ? normalized.x >= 0
        ? 'right'
        : 'left'
      : null,
  ].filter((direction): direction is LightPositionKey => Boolean(direction))

  if (directions.length <= 1) {
    return directions[0] ?? getDominantDirection(normalized)
  }

  return `${directions.join('_')}_45` as LightingAnglePreset
}

export function mapLightPositionToInitialLatent(
  values: Pick<ImageLightingValues, 'activePosition' | 'position'>,
): ImageLightingInitialLatent {
  if (values.activePosition) {
    const presetMap: Record<LightPositionKey, ImageLightingInitialLatent> = {
      left: 'Left',
      right: 'Right',
      top: 'Top',
      bottom: 'Bottom',
      front: 'None',
      back: 'None',
    }
    return presetMap[values.activePosition] ?? 'None'
  }

  const horizontalMagnitude = Math.abs(values.position.x)
  const verticalMagnitude = Math.abs(values.position.y)
  const depthMagnitude = Math.abs(values.position.z)
  if (
    horizontalMagnitude < depthMagnitude * AXIS_ACTIVATION_THRESHOLD &&
    verticalMagnitude < depthMagnitude * AXIS_ACTIVATION_THRESHOLD
  ) {
    return 'None'
  }

  if (verticalMagnitude >= horizontalMagnitude) {
    return values.position.y >= 0 ? 'Top' : 'Bottom'
  }
  return values.position.x >= 0 ? 'Right' : 'Left'
}

export function buildImageLightingRequest(
  sourceImageUrl: string,
  values: ImageLightingValues,
): ImageLightingRequest {
  return {
    fileId: sourceImageUrl,
    angle: {
      preset: mapLightPositionToAnglePreset(values),
    },
    brightnessPercent: Math.round(clamp(values.intensity, 0, 1) * 100),
    temperatureK: Math.round(
      clamp(
        values.colorTemperature,
        LIGHTING_TEMPERATURE_RANGE.min,
        LIGHTING_TEMPERATURE_RANGE.max,
      ),
    ),
    rimEnabled: values.rimLightEnabled,
    rimPreset: DEFAULT_RIM_PRESET,
  }
}
