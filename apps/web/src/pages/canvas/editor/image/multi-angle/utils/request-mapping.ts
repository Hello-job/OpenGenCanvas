import type { ImageAngleRequest, ImageAngleValues } from '../types'

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function roundTo(value: number, precision: number) {
  const factor = 10 ** precision
  return Math.round(value * factor) / factor
}

export function mapImageAngleValuesToRequest(values: ImageAngleValues): ImageAngleRequest {
  return {
    yawDegrees: Math.round(clamp(values.rotate, -90, 90)),
    pitchDegrees: Math.round(clamp(values.tilt, -45, 45)),
    forwardAmount: roundTo(clamp(values.zoom, 0, 10) / 10, 2),
    wideAngle: values.wideAngle,
  }
}

export function mapImageAngleValuesToPreview(values: ImageAngleValues) {
  return {
    rotateXDegrees: clamp(values.tilt, -45, 45),
    rotateYDegrees: -clamp(values.rotate, -90, 90),
    scale: 1 + clamp(values.zoom, 0, 10) / 10,
  }
}

export function mapImageAngleDragToValues({
  rotate,
  tilt,
  deltaX,
  deltaY,
  width,
  height,
}: {
  rotate: number
  tilt: number
  deltaX: number
  deltaY: number
  width: number
  height: number
}) {
  const rotateDelta = width > 0 ? (deltaX / (width / 2)) * 90 : 0
  const tiltDelta = height > 0 ? (deltaY / (height / 2)) * 45 : 0

  return {
    rotate: clamp(Math.round(rotate - rotateDelta), -90, 90),
    tilt: clamp(Math.round(tilt - tiltDelta), -45, 45),
  }
}
