import { createWebGLTransition } from './webgl-transition'
import type { ClipTransition } from '../types'

function smooth(value: number) {
  const t = Math.max(0, Math.min(1, value))
  return t * t * (3 - 2 * t)
}

// 每个预览区共享一组纹理，切换效果只改参数。上下文恢复后需要重新分配 GPU 资源。
export function createTransitionPainter() {
  const surface = document.createElement('canvas')
  let renderer: ReturnType<typeof createWebGLTransition> | undefined
  const lost = (event: Event) => event.preventDefault()
  const restore = () => {
    renderer = undefined
  }
  surface.addEventListener('webglcontextlost', lost)
  surface.addEventListener('webglcontextrestored', restore)
  return {
    draw(
      context: CanvasRenderingContext2D,
      incoming: HTMLCanvasElement,
      kind: ClipTransition['kind'],
      progress: number,
    ) {
      if (progress <= 0) return
      if (progress >= 1) {
        context.save()
        context.globalCompositeOperation = 'copy'
        context.drawImage(incoming, 0, 0)
        context.restore()
        return
      }
      if (renderer === undefined) renderer = createWebGLTransition(surface)
      if (!renderer?.draw(context, incoming, kind, progress))
        drawEditTransition(context, incoming, kind, progress)
    },
    dispose() {
      surface.removeEventListener('webglcontextlost', lost)
      surface.removeEventListener('webglcontextrestored', restore)
      renderer?.dispose()
    },
  }
}

// 传入的第二帧是逐帧重绘的临时画布，可直接在该图层上绘制遮罩。
export function drawEditTransition(
  context: CanvasRenderingContext2D,
  incoming: HTMLCanvasElement,
  kind: ClipTransition['kind'],
  progress: number,
) {
  const { width, height } = incoming
  const cx = width / 2
  const cy = height / 2
  const radius = Math.hypot(cx, cy)
  // 两层按互补权重相加，保留画中画的透明留边和不透明度。
  const blend = (weight: number) => {
    context.globalCompositeOperation = 'destination-in'
    context.globalAlpha = 1 - weight
    context.fillStyle = 'black'
    context.fillRect(0, 0, width, height)
    context.globalCompositeOperation = 'lighter'
    context.globalAlpha = weight
    context.drawImage(incoming, 0, 0)
  }
  context.save()
  if (kind === 'dissolve' || kind === 'black' || kind === 'white') {
    if (kind !== 'dissolve') {
      const next = incoming.getContext('2d')!
      next.save()
      next.globalCompositeOperation = context.globalCompositeOperation = 'source-atop'
      next.fillStyle = context.fillStyle = kind
      context.globalAlpha = smooth(progress / 0.2)
      next.globalAlpha = 1 - smooth(progress / 0.8)
      context.fillRect(0, 0, width, height)
      next.fillRect(0, 0, width, height)
      next.restore()
    }
    blend(progress)
  } else if (kind === 'zoomin') {
    context.globalCompositeOperation = 'copy'
    const scale = smooth(1 - 2 * progress)
    if (scale > 0) {
      context.drawImage(
        context.canvas,
        cx * (1 - scale),
        cy * (1 - scale),
        Math.max(1, width * scale),
        Math.max(1, height * scale),
        0,
        0,
        width,
        height,
      )
    } else {
      context.drawImage(context.canvas, cx, cy, 1, 1, 0, 0, width, height)
      blend(smooth(2 * progress - 1))
    }
  } else if (kind === 'circlecrop' || kind === 'rectcrop') {
    const size = Math.abs(2 * progress - 1)
    if (progress >= 0.5) {
      context.globalCompositeOperation = 'copy'
      context.drawImage(incoming, 0, 0)
      context.globalCompositeOperation = 'source-over'
    }
    context.beginPath()
    context.rect(0, 0, width, height)
    if (kind === 'circlecrop') context.arc(cx, cy, radius * size ** 3, 0, 2 * Math.PI)
    else context.rect(cx * (1 - size), cy * (1 - size), width * size, height * size)
    context.fillStyle = 'black'
    context.fill('evenodd')
  } else if (
    kind === 'circleopen' ||
    kind === 'circleclose' ||
    kind === 'vertopen' ||
    kind === 'horzopen'
  ) {
    const layer = incoming.getContext('2d')!
    const radial = kind === 'circleopen' || kind === 'circleclose'
    const horizontal = kind === 'vertopen'
    const gradient = radial
      ? layer.createRadialGradient(cx, cy, 0, cx, cy, radius)
      : layer.createLinearGradient(0, 0, horizontal ? width : 0, horizontal ? 0 : height)
    // 用渐变采样导出器的软边曲线，不读取整帧像素。
    for (let i = 0; i <= 32; i++) {
      const d = i / 32
      let alpha = smooth(2 * progress - Math.abs(2 * d - 1))
      if (kind === 'circleopen') alpha = 1 - smooth(d + (0.5 - progress) * 3)
      if (kind === 'circleclose') alpha = smooth(d + (progress - 0.5) * 3)
      gradient.addColorStop(d, `rgba(0,0,0,${alpha})`)
    }
    layer.save()
    layer.globalCompositeOperation = 'destination-in'
    context.globalCompositeOperation = 'destination-out'
    context.fillStyle = gradient
    context.fillRect(0, 0, width, height)
    layer.fillStyle = gradient
    layer.fillRect(0, 0, width, height)
    layer.restore()
    context.globalCompositeOperation = 'lighter'
    context.drawImage(incoming, 0, 0)
  } else if (kind.startsWith('wind')) {
    const horizontal = kind === 'windleft' || kind === 'windright'
    const reverse = kind === 'windleft' || kind === 'windup'
    const length = horizontal ? width : height
    const breadth = horizontal ? height : width
    const layer = incoming.getContext('2d')!
    layer.save()
    layer.globalCompositeOperation = 'destination-in'
    context.globalCompositeOperation = 'destination-out'
    for (let i = 0; i < breadth; i++) {
      const line = horizontal ? breadth - i - 1 : i
      const random = Math.sin(line * 12.9898) * 43758.5453
      const edge = ((6 * progress - (random - Math.floor(random))) * length) / 4
      const start = reverse ? length - edge : edge
      const end = start + ((reverse ? 1 : -1) * length) / 4
      const mask = horizontal
        ? layer.createLinearGradient(start, 0, end, 0)
        : layer.createLinearGradient(0, start, 0, end)
      for (let step = 0; step <= 8; step++)
        mask.addColorStop(step / 8, `rgba(0,0,0,${smooth(step / 8)})`)
      context.fillStyle = mask
      if (horizontal) context.fillRect(0, i, width, 1)
      else context.fillRect(i, 0, 1, height)
      layer.fillStyle = mask
      layer.save()
      layer.beginPath()
      if (horizontal) layer.rect(0, i, width, 1)
      else layer.rect(i, 0, 1, height)
      layer.clip()
      layer.fillRect(0, 0, width, height)
      layer.restore()
    }
    layer.restore()
    context.globalCompositeOperation = 'lighter'
    context.drawImage(incoming, 0, 0)
  } else if (kind.startsWith('slide')) {
    let dx = 0,
      dy = 0
    if (kind === 'slideleft') dx = -width
    if (kind === 'slideright') dx = width
    if (kind === 'slideup') dy = -height
    if (kind === 'slidedown') dy = height
    const x = Math.round(dx * progress),
      y = Math.round(dy * progress)
    context.globalCompositeOperation = 'copy'
    context.drawImage(context.canvas, x, y)
    context.globalCompositeOperation = 'source-over'
    context.drawImage(incoming, x - dx, y - dy)
  } else if (progress > 0) {
    const horizontal = kind === 'wipeleft' || kind === 'wiperight'
    const w = horizontal ? width * progress : width
    const h = horizontal ? height : height * progress
    const x = kind === 'wipeleft' ? width - w : 0
    const y = kind === 'wipeup' ? height - h : 0
    context.clearRect(x, y, w, h)
    context.drawImage(incoming, x, y, w, h, x, y, w, h)
  }
  context.restore()
}
