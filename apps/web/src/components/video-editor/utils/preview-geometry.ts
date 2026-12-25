import type { MediaClip } from '../types'

export const DEFAULT_CLIP_TRANSFORM = { x: 0.5, y: 0.5, scale: 1 }
export const MIN_CLIP_SCALE = 0.1
export const MAX_CLIP_SCALE = 8

export function videoBounds(clip: MediaClip, width: number, height: number) {
  const transform = clip.transform ?? DEFAULT_CLIP_TRANSFORM
  const fit = Math.min(width / clip.source.width, height / clip.source.height)
  const w = clip.source.width * fit * transform.scale
  const h = clip.source.height * fit * (clip.transform?.scaleY ?? transform.scale)
  return {
    x: transform.x * width - w / 2,
    y: transform.y * height - h / 2,
    width: w,
    height: h,
  }
}

// 以预览屏幕像素判断，缩放编辑器不会改变吸附手感。
function nearestGuide(points: number[], length: number) {
  let hit: { line: number; delta: number } | undefined
  for (const line of [0, length / 2, length])
    for (const point of points) {
      const delta = line - point
      if (Math.abs(delta) <= 6 && (!hit || Math.abs(delta) < Math.abs(hit.delta)))
        hit = { line, delta }
    }
  return hit
}

export function transformMedia(
  clip: MediaClip,
  mode: string,
  dx: number,
  dy: number,
  width: number,
  height: number,
  snap: boolean,
) {
  const move = mode === 'move'
  const sx = move ? 0 : Number(mode.includes('e')) - Number(mode.includes('w'))
  const sy = move ? 0 : Number(mode.includes('s')) - Number(mode.includes('n'))
  const initial = clip.transform ?? DEFAULT_CLIP_TRANSFORM
  const oldY = clip.transform?.scaleY ?? initial.scale
  const b = videoBounds(clip, width, height)
  const clamp = (factor: number, scale: number) =>
    Math.max(MIN_CLIP_SCALE / scale, Math.min(MAX_CLIP_SCALE / scale, factor))
  const uniform = (factor: number) =>
    Math.max(
      MIN_CLIP_SCALE / Math.min(initial.scale, oldY),
      Math.min(MAX_CLIP_SCALE / Math.max(initial.scale, oldY), factor),
    )
  let fx = clamp(1 + (sx * dx) / b.width, initial.scale),
    fy = clamp(1 + (sy * dy) / b.height, oldY)
  if (sx && sy)
    fx = fy = uniform(1 + (sx * dx * b.width + sy * dy * b.height) / (b.width ** 2 + b.height ** 2))
  const points = (start: number, size: number, d: number, side: number, factor: number) => {
    if (move) return [start + d, start + d + size / 2, start + d + size]
    if (!side) return []
    return [start + (side < 0 ? size * (1 - factor) : size * factor)]
  }
  const x = points(b.x, b.width, dx, sx, fx),
    y = points(b.y, b.height, dy, sy, fy)
  const gx = snap ? nearestGuide(x, width) : undefined,
    gy = snap ? nearestGuide(y, height) : undefined
  if (!move) {
    if (sx && sy) {
      // 角点沿较近的参考线吸附，另一轴随比例变化。
      if (gx && (!gy || Math.abs(gx.delta) <= Math.abs(gy.delta)))
        fx = fy = uniform(fx + (sx * gx.delta) / b.width)
      else if (gy) fx = fy = uniform(fy + (sy * gy.delta) / b.height)
    } else {
      if (gx) fx = clamp(fx + (sx * gx.delta) / b.width, initial.scale)
      if (gy) fy = clamp(fy + (sy * gy.delta) / b.height, oldY)
    }
  }
  const tx = move ? dx + (gx?.delta ?? 0) : (sx * b.width * (fx - 1)) / 2
  const ty = move ? dy + (gy?.delta ?? 0) : (sy * b.height * (fy - 1)) / 2
  const transform = {
    ...initial,
    x: initial.x + tx / width,
    y: initial.y + ty / height,
  }
  const next = {
    ...clip,
    transform: move ? transform : { ...transform, scale: initial.scale * fx, scaleY: oldY * fy },
  }
  return {
    next,
    guides: {
      x:
        gx && (move || Math.abs(points(b.x, b.width, dx, sx, fx)[0] - gx.line) < 1e-6)
          ? gx.line
          : undefined,
      y:
        gy && (move || Math.abs(points(b.y, b.height, dy, sy, fy)[0] - gy.line) < 1e-6)
          ? gy.line
          : undefined,
    },
  }
}
