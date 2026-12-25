import type { TextClip } from '../types'

export function textAnimationRanges(clip: TextClip) {
  const { enter, exit, loop } = clip.animation ?? {}
  const start = clip.start
  const end = start + clip.duration
  if (loop) return [{ start, end }]
  const ranges = []
  if (enter) ranges.push({ start, end: Math.min(end, start + enter.duration) })
  if (exit) ranges.push({ start: Math.max(start, end - exit.duration), end })
  return ranges
}

export function animateText(
  ctx: CanvasRenderingContext2D,
  clip: TextClip,
  time: number,
  bounds: { x: number; y: number; width: number; height: number },
  height: number,
) {
  if (!clip.animation) return
  const { enter, exit, loop } = clip.animation
  const elapsed = time - clip.start
  const centerX = bounds.x + bounds.width / 2
  const centerY = bounds.y + bounds.height / 2
  let scale =
    loop?.kind === 'pulse' ? 1 + 0.07 * Math.sin((elapsed / loop.duration) * Math.PI * 2) : 1
  // 入场和出场可以重叠。分别计算离完全显示还差多少，再叠加透明度、位移和缩放。
  for (const effect of [enter, exit]) {
    if (!effect) continue
    const distance = effect === enter ? elapsed : clip.duration - elapsed
    const progress = Math.max(0, Math.min(1, distance / Math.min(clip.duration, effect.duration)))
    if (progress >= 1) continue
    const remaining = (1 - progress) ** 3
    switch (effect.kind) {
      case 'fadeIn':
      case 'fadeOut':
        ctx.globalAlpha *= progress
        break
      case 'blurIn':
      case 'blurOut':
        ctx.globalAlpha *= progress
        ctx.filter = `blur(${(remaining * height) / 50}px)`
        break
      case 'springUp':
        ctx.translate(0, (remaining * Math.cos(progress * 11) * height) / 10)
        ctx.globalAlpha *= Math.min(1, progress * 4)
        break
      case 'slideDown':
        ctx.translate(0, (remaining * height) / 10)
        ctx.globalAlpha *= Math.min(1, progress * 4)
        break
      case 'slideLeft':
      case 'slideRight':
      case 'exitRight':
      case 'exitLeft':
        ctx.translate(
          (effect.kind === 'slideLeft' || effect.kind === 'exitRight' ? 1 : -1) *
            remaining *
            bounds.width,
          0,
        )
        ctx.globalAlpha *= Math.min(1, progress * 4)
        break
      case 'zoomIn':
      case 'zoomOut':
        scale *= 1 - remaining * 0.85
        ctx.globalAlpha *= Math.min(1, progress * 4)
        break
      case 'wipeIn':
      case 'wipeOut':
        ctx.beginPath()
        ctx.rect(bounds.x - height, 0, height + bounds.width * progress, height)
        ctx.clip()
        break
    }
  }
  if (scale !== 1) {
    ctx.translate(centerX, centerY)
    ctx.scale(scale, scale)
    ctx.translate(-centerX, -centerY)
  }
}
