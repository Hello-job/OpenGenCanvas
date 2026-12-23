import type { EditorElement, ImageElement, PathElement, PenElement, RectElement } from './types'

export const clampValue = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

const scalePoint = (
  point: { x: number; y: number },
  anchor: { x: number; y: number },
  sx: number,
  sy: number,
) => ({
  x: anchor.x + (point.x - anchor.x) * sx,
  y: anchor.y + (point.y - anchor.y) * sy,
})

type Coordinates = { x: number; y: number }

export function transformInk<T extends PathElement | PenElement>(
  layer: T,
  transform: (point: Coordinates) => Coordinates,
): T {
  const next = {
    ...layer,
    points: layer.points.map((p) => ({ ...p, ...transform(p) })),
  }
  if (next.type === 'pen' && next.anchors) {
    next.anchors = next.anchors.map((p) => ({
      ...transform(p),
      in: p.in && transform(p.in),
      out: p.out && transform(p.out),
    }))
  }
  if (next.eraserStrokes) {
    next.eraserStrokes = next.eraserStrokes.map((s) => ({
      ...s,
      points: s.points.map(transform),
    }))
  }
  return next
}

export const scaleElement = (
  el: EditorElement,
  sx: number,
  sy: number,
  anchor: { x: number; y: number },
): EditorElement => {
  if (el.type === 'rect' || el.type === 'image') {
    const topLeft = scalePoint({ x: el.x, y: el.y }, anchor, sx, sy)
    const bottomRight = scalePoint({ x: el.x + el.width, y: el.y + el.height }, anchor, sx, sy)
    return {
      ...el,
      x: topLeft.x,
      y: topLeft.y,
      width: bottomRight.x - topLeft.x,
      height: bottomRight.y - topLeft.y,
    }
  }
  if (el.type === 'text') {
    const point = scalePoint({ x: el.x, y: el.y }, anchor, sx, sy)
    const nextScaleX = (el.scaleX ?? 1) * sx
    const nextScaleY = (el.scaleY ?? 1) * sy
    return {
      ...el,
      x: point.x,
      y: point.y,
      scaleX: Math.abs(nextScaleX) < 0.05 ? 0.05 * Math.sign(nextScaleX || 1) : nextScaleX,
      scaleY: Math.abs(nextScaleY) < 0.05 ? 0.05 * Math.sign(nextScaleY || 1) : nextScaleY,
    }
  }
  if (el.type === 'line' || el.type === 'arrow') {
    const p1 = scalePoint({ x: el.x1, y: el.y1 }, anchor, sx, sy)
    const p2 = scalePoint({ x: el.x2, y: el.y2 }, anchor, sx, sy)
    return { ...el, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y }
  }
  if (el.type === 'path' || el.type === 'pen') {
    return transformInk(el, (point) => scalePoint(point, anchor, sx, sy))
  }
  return el
}

export const resolveThumbnailTransform = (
  bounds: { x: number; y: number; width: number; height: number },
  size = 64,
  padding = 6,
) => {
  const safeWidth = Math.max(1, bounds.width)
  const safeHeight = Math.max(1, bounds.height)
  const scale = Math.min((size - padding * 2) / safeWidth, (size - padding * 2) / safeHeight)
  return {
    scale,
    offsetX: (size - safeWidth * scale) / 2 - bounds.x * scale,
    offsetY: (size - safeHeight * scale) / 2 - bounds.y * scale,
  }
}

export const normalizeRect = (el: RectElement) => {
  const x = Math.min(el.x, el.x + el.width)
  const y = Math.min(el.y, el.y + el.height)
  const width = Math.abs(el.width)
  const height = Math.abs(el.height)
  return { x, y, width, height }
}

export const getBoundsCenter = (bounds: {
  x: number
  y: number
  width: number
  height: number
}) => ({
  x: bounds.x + bounds.width / 2,
  y: bounds.y + bounds.height / 2,
})

export const rotatePoint = (
  point: { x: number; y: number },
  center: { x: number; y: number },
  angle: number,
) => {
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const dx = point.x - center.x
  const dy = point.y - center.y
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  }
}

export const translateElement = (el: EditorElement, dx: number, dy: number): EditorElement => {
  if (el.type === 'rect' || el.type === 'image') {
    return { ...el, x: el.x + dx, y: el.y + dy }
  }
  if (el.type === 'text') {
    return { ...el, x: el.x + dx, y: el.y + dy }
  }
  if (el.type === 'line' || el.type === 'arrow') {
    return {
      ...el,
      x1: el.x1 + dx,
      y1: el.y1 + dy,
      x2: el.x2 + dx,
      y2: el.y2 + dy,
    }
  }
  if (el.type === 'path' || el.type === 'pen') {
    return transformInk(el, (p) => ({ x: p.x + dx, y: p.y + dy }))
  }
  return el
}

export function resolveImageCrop(
  image: ImageElement,
  rect: { x: number; y: number; width: number; height: number },
  source: { width: number; height: number },
) {
  const scaleX = source.width / image.width
  const scaleY = source.height / image.height
  const x = rect.x - image.x
  const y = rect.y - image.y
  const center = rotatePoint(
    getBoundsCenter(rect),
    getBoundsCenter(image),
    ((image.rotation ?? 0) * Math.PI) / 180,
  )
  return {
    sourceX: (image.flipX ? image.width - x - rect.width : x) * scaleX,
    sourceY: (image.flipY ? image.height - y - rect.height : y) * scaleY,
    sourceWidth: rect.width * scaleX,
    sourceHeight: rect.height * scaleY,
    placement: {
      x: center.x - rect.width / 2,
      y: center.y - rect.height / 2,
      width: rect.width,
      height: rect.height,
    },
  }
}
