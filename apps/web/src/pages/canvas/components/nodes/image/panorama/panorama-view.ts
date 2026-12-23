export type PanoramaView = {
  yaw: number
  pitch: number
  fov: number
  aspect: number
}
export type PanoramaCaptureKind = 'current' | 'four' | 'twelve'
export type PanoramaCaptureView = {
  yaw: number
  pitch: number
  horizontalFov: number
}

export const PANORAMA_PITCH_LIMITS = {
  min: -60,
  max: 70,
} as const

export function getPanoramaCaptureViews(
  kind: PanoramaCaptureKind,
  view: PanoramaView,
): Array<PanoramaCaptureView | undefined> {
  if (kind === 'current') return [undefined]
  const count = kind === 'four' ? 4 : 12
  const clampedPitch = Math.min(
    Math.max(view.pitch, PANORAMA_PITCH_LIMITS.min),
    PANORAMA_PITCH_LIMITS.max,
  )
  return Array.from({ length: count }, (_, index) => ({
    yaw: (view.yaw + (index * 360) / count) % 360,
    pitch: clampedPitch,
    horizontalFov: 360 / count,
  }))
}

export function verticalPanoramaFov(horizontalFov: number, aspect: number) {
  return (2 * Math.atan(Math.tan((horizontalFov * Math.PI) / 360) / aspect) * 180) / Math.PI
}

export const DEFAULT_PANORAMA_VIEW: PanoramaView = {
  yaw: 90,
  pitch: 0,
  fov: 60,
  aspect: 1,
}

export function panoramaZoom(fov: number) {
  return Math.tan(Math.PI / 6) / Math.tan((fov * Math.PI) / 360)
}

export function projectPanoramaAxes(view: Pick<PanoramaView, 'yaw' | 'pitch'>) {
  const yaw = (view.yaw * Math.PI) / 180
  const pitch = (view.pitch * Math.PI) / 180
  return [
    {
      label: 'X',
      x: -Math.sin(yaw),
      y: Math.sin(pitch) * Math.cos(yaw),
      depth: -Math.cos(pitch) * Math.cos(yaw),
      color: '#f06c75',
    },
    {
      label: 'Y',
      x: 0,
      y: -Math.cos(pitch),
      depth: -Math.sin(pitch),
      color: '#56ce8a',
    },
    {
      label: 'Z',
      x: Math.cos(yaw),
      y: Math.sin(pitch) * Math.sin(yaw),
      depth: -Math.cos(pitch) * Math.sin(yaw),
      color: '#57a8e8',
    },
  ].sort((a, b) => a.depth - b.depth)
}
