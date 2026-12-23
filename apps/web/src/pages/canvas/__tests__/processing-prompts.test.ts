import { describe, expect, it } from 'vitest'
import { DEFAULT_IMAGE_LIGHTING_VALUES } from '@/pages/canvas/editor/image/lighting/default-values'
import { buildImageLightingRequest } from '@/pages/canvas/editor/image/lighting/utils/request-mapping'
import { resolveLightPositionPresetKey } from '@/pages/canvas/editor/image/lighting/utils/position-preset'
import { sphericalPoint } from '@/pages/canvas/editor/image/lighting/utils/geometry'
import { SPHERE_RADIUS } from '@/pages/canvas/editor/image/lighting/constants'
import {
  mapImageAngleDragToValues,
  mapImageAngleValuesToRequest,
  mapImageAngleValuesToPreview,
} from '@/pages/canvas/editor/image/multi-angle/utils/request-mapping'

describe('migrated image processing controls', () => {
  it('maps drag distance to camera angles consistently with the cube preview and task prompt', () => {
    const drag = mapImageAngleDragToValues({
      rotate: 30,
      tilt: -20,
      deltaX: 150,
      deltaY: -100,
      width: 300,
      height: 200,
    })
    expect(drag).toEqual({ rotate: -60, tilt: 25 })
    const values = { ...drag, zoom: 8, wideAngle: true }
    expect(mapImageAngleValuesToPreview(values)).toEqual({
      rotateXDegrees: 25,
      rotateYDegrees: 60,
      scale: 1.8,
    })
    const request = mapImageAngleValuesToRequest(values)
    expect(request).toEqual({
      yawDegrees: -60,
      pitchDegrees: 25,
      forwardAmount: 0.8,
      wideAngle: true,
    })
  })
  it('clamps extreme dragging and lens values', () => {
    expect(
      mapImageAngleValuesToRequest({ rotate: -300, tilt: 100, zoom: 20, wideAngle: false }),
    ).toEqual({ yawDegrees: -90, pitchDegrees: 45, forwardAmount: 1, wideAngle: false })
  })
  it('maps a spherical light position and controls to a relighting prompt without changing framing', () => {
    const position = sphericalPoint(0, 170, SPHERE_RADIUS)
    expect(resolveLightPositionPresetKey(position)).toBe('left')
    const input = buildImageLightingRequest('asset-id', {
      ...DEFAULT_IMAGE_LIGHTING_VALUES,
      activePosition: 'left',
      intensity: 0.25,
      colorTemperature: 3200,
      rimLightEnabled: false,
    })
    expect(input).toMatchObject({
      brightnessPercent: 25,
      temperatureK: 3200,
      rimEnabled: false,
      angle: { preset: 'left' },
    })
  })
})
