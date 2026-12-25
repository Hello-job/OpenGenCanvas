import type { DirectorSceneObject } from '@/types/director'
import type { PerspectiveCamera } from 'three'
type DirectorCameraFraming = NonNullable<DirectorSceneObject['framing']>

export const DEFAULT_FRAME_SCALE = 0.83

export function getDirectorFrame(
  width: number,
  height: number,
  ratio: number | null,
  framing?: DirectorCameraFraming,
) {
  const aspect = ratio ?? framing?.aspect ?? width / height
  const scale = framing?.scale ?? DEFAULT_FRAME_SCALE
  const w = Math.min(width, height * aspect) * scale
  const h = w / aspect
  const x = Math.max(0, Math.min(width - w, (framing?.centerX ?? 0.5) * width - w / 2))
  const y = Math.max(0, Math.min(height - h, (framing?.centerY ?? 0.5) * height - h / 2))
  return { x, y, width: w, height: h }
}

export function resizeDirectorFrame(
  frame: { x: number; y: number; width: number; height: number },
  bounds: { width: number; height: number },
  corner: 'nw' | 'ne' | 'sw' | 'se',
  dx: number,
  dy: number,
  aspect: number | null,
) {
  const west = corner.endsWith('w')
  const north = corner.startsWith('n')
  const anchorX = west ? frame.x + frame.width : frame.x
  const anchorY = north ? frame.y + frame.height : frame.y
  const maxWidth = west ? anchorX : bounds.width - anchorX
  const maxHeight = north ? anchorY : bounds.height - anchorY
  const requestedWidth = frame.width + (west ? -dx : dx)
  const requestedHeight = frame.height + (north ? -dy : dy)
  let width = Math.min(maxWidth, Math.max(64, requestedWidth))
  let height = Math.min(maxHeight, Math.max(64, requestedHeight))
  if (aspect !== null) {
    // 把指针投影到固定画幅的对角线上，对角锚点保持原位。
    const projectedHeight = (requestedWidth * aspect + requestedHeight) / (aspect * aspect + 1)
    height = Math.min(maxHeight, maxWidth / aspect, Math.max(64, 64 / aspect, projectedHeight))
    width = height * aspect
  }
  return {
    x: west ? anchorX - width : anchorX,
    y: north ? anchorY - height : anchorY,
    width,
    height,
  }
}

export type CameraCrop = {
  viewportRatio: number
  frame: ReturnType<typeof getDirectorFrame>
}

// Render the same rectangle as the masked camera viewport, independent of output resolution.
export function cameraCrop(
  viewportRatio: number,
  aspect: number | null,
  framing?: DirectorCameraFraming,
): CameraCrop {
  return { viewportRatio, frame: getDirectorFrame(viewportRatio, 1, aspect, framing) }
}

export function applyCameraCrop(camera: PerspectiveCamera, { viewportRatio, frame }: CameraCrop) {
  camera.zoom = DEFAULT_FRAME_SCALE
  camera.setViewOffset(viewportRatio, 1, frame.x, frame.y, frame.width, frame.height)
}

export function cameraViewportRatio(element: Element) {
  const stage = element.closest('[data-director-stage]')
  const header = stage?.querySelector<HTMLElement>('[data-director-stage-header]')
  const height = (stage?.clientHeight ?? 0) - (header?.offsetHeight ?? 0)
  return stage?.clientWidth && height > 0
    ? stage.clientWidth / height
    : element.clientWidth / Math.max(1, element.clientHeight) || 16 / 9
}
