import type { ExpandFrame } from '@/pages/canvas/editor/image/operations'

export type ImageSize = { width: number; height: number }
export type ExpandCorner = 'tl' | 'tr' | 'bl' | 'br'
export function validExpandFrame(frame: ExpandFrame, source: ImageSize) {
  return (
    [frame.width, frame.height, frame.x, frame.y].every(Number.isInteger) &&
    frame.width >= 32 &&
    frame.height >= 32 &&
    frame.width <= 4096 &&
    frame.height <= 4096 &&
    frame.width * frame.height <= 4194304 &&
    frame.x >= 0 &&
    frame.y >= 0 &&
    frame.x + source.width <= frame.width &&
    frame.y + source.height <= frame.height &&
    (frame.width > source.width || frame.height > source.height) &&
    frame.width / frame.height <= 16 &&
    frame.height / frame.width <= 16
  )
}
export function initialExpandFrame(source: ImageSize): ExpandFrame {
  const width = Math.min(4096, Math.round(source.width * 1.25))
  const height = Math.min(4096, Math.round(source.height * 1.25))
  return {
    width,
    height,
    x: Math.max(0, Math.floor((width - source.width) / 2)),
    y: Math.max(0, Math.floor((height - source.height) / 2)),
  }
}
export function moveExpandImage(
  frame: ExpandFrame,
  source: ImageSize,
  dx: number,
  dy: number,
): ExpandFrame {
  return {
    ...frame,
    x: Math.max(0, Math.min(frame.width - source.width, Math.round(frame.x + dx))),
    y: Math.max(0, Math.min(frame.height - source.height, Math.round(frame.y + dy))),
  }
}
// Adapted from tamen-web's expansion frame: resizing changes padding, never crops the source.
export function resizeExpandFrame(
  frame: ExpandFrame,
  source: ImageSize,
  corner: ExpandCorner,
  dx: number,
  dy: number,
): ExpandFrame {
  const left = corner.includes('l') ? Math.max(0, Math.round(frame.x - dx)) : frame.x
  const top = corner.includes('t') ? Math.max(0, Math.round(frame.y - dy)) : frame.y
  const right = corner.includes('r')
    ? Math.max(0, Math.round(frame.width - frame.x - source.width + dx))
    : frame.width - frame.x - source.width
  const bottom = corner.includes('b')
    ? Math.max(0, Math.round(frame.height - frame.y - source.height + dy))
    : frame.height - frame.y - source.height
  const next = {
    width: left + source.width + right,
    height: top + source.height + bottom,
    x: left,
    y: top,
  }
  return validExpandFrame(next, source) ? next : frame
}
export function expandAspect(frame: ExpandFrame, source: ImageSize, ratio: number): ExpandFrame {
  let width = frame.width,
    height = frame.height
  if (width / height < ratio) width = Math.ceil(height * ratio)
  else height = Math.ceil(width / ratio)
  const next = {
    width,
    height,
    x: Math.floor((width - source.width) / 2),
    y: Math.floor((height - source.height) / 2),
  }
  return validExpandFrame(next, source) ? next : frame
}
