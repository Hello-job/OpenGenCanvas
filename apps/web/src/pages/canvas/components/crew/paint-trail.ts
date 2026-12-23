import type { Pose } from './motion'
import { paints } from './painting'

// One clipped, temporary drawing surface per painter. The owning status element
// unmounts on completion, removing the strokes even before the next render tick.
export function createPaintTrail(id: number) {
  const canvas = document.createElement('canvas')
  canvas.className = 'absolute inset-0 size-full'
  const ctx = canvas.getContext('2d')
  const color = paints[id]
  const points: { x: number; y: number; time: number }[] = []
  function clear() {
    if (canvas.parentElement) canvas.remove()
    points.length = 0
  }
  function draw(pose: Pose, host: HTMLElement | undefined, time: number) {
    const contact = pose.paint
    if (!ctx || !host || !contact) return clear()
    if (host !== canvas.parentElement) {
      clear()
      host.append(canvas)
    }
    const { frame, tipX, tipY } = contact
    const { width, height } = frame
    const unit = pose.unit
    const scale = Math.min(2, 900 / Math.max(width, height))
    const w = Math.ceil(width * scale),
      h = Math.ceil(height * scale)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    ctx.setTransform(w / width, 0, 0, h / height, 0, 0)
    ctx.clearRect(0, 0, width, height)
    const point = { x: (tipX - frame.x) / width, y: (tipY - frame.y) / height, time }
    points.push(point)
    while (points.length && time - points[0].time > 1.65) points.shift()
    ctx.lineCap = 'butt'
    const stroke = unit * (id === 0 ? 1.25 : 0.85)
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i]
      ctx.globalAlpha = 0.86 * (1 - (time - a.time) / 1.65) ** 1.5
      ctx.strokeStyle = color.paint
      ctx.lineWidth = stroke
      ctx.beginPath()
      ctx.moveTo(a.x * width, a.y * height)
      ctx.lineTo(b.x * width, b.y * height)
      ctx.stroke()
    }
    ctx.lineWidth = Math.max(0.7, stroke * 0.045)
    ctx.strokeStyle = color.light
    for (let i = -3; i <= 3; i++) {
      ctx.beginPath()
      for (const point of points) {
        const dy = stroke * (i * 0.135 + 0.024 * Math.sin(point.time * 29 + i))
        ctx.lineTo(point.x * width, point.y * height + dy)
      }
      ctx.globalAlpha = 0.19
      ctx.stroke()
    }
    ctx.globalAlpha = 1
    for (const sign of [-1, 1]) {
      const x = pose.x - frame.x + sign * unit * 1.085
      ctx.strokeStyle = '#d1ad78'
      ctx.lineWidth = Math.max(0.8, unit * 0.039)
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, pose.y - frame.y)
      ctx.stroke()
      ctx.fillStyle = '#584632'
      ctx.fillRect(x - unit * 0.11, 0, unit * 0.22, unit * 0.23)
    }
  }
  return { draw, clear }
}
