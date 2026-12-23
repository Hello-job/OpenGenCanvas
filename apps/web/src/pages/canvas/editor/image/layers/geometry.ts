import type { ImageLayer } from './document'

// Keep the opposite corner fixed in canvas pixels, including rotation and flips.
export function transformLayer(
  layer: ImageLayer,
  canvas: { width: number; height: number },
  dx: number,
  dy: number,
  corner?: string,
): Partial<ImageLayer> {
  if (!corner)
    return {
      x: Math.max(-2, Math.min(2, layer.x + dx / canvas.width)),
      y: Math.max(-2, Math.min(2, layer.y + dy / canvas.height)),
    }
  const angle = (layer.rotation * Math.PI) / 180,
    c = Math.cos(angle),
    s = Math.sin(angle),
    fx = layer.flipX ? -1 : 1,
    fy = layer.flipY ? -1 : 1
  const sx = corner.includes('l') ? -1 : 1,
    sy = corner.includes('t') ? -1 : 1
  const oldW = layer.width * canvas.width,
    oldH = layer.height * canvas.height
  const w = Math.max(
    0.001 * canvas.width,
    Math.min(4 * canvas.width, oldW + sx * (dx * c + dy * s) * fx),
  )
  const h = Math.max(
    0.001 * canvas.height,
    Math.min(4 * canvas.height, oldH + sy * (-dx * s + dy * c) * fy),
  )
  const ux = ((sx * (w - oldW)) / 2) * fx,
    uy = ((sy * (h - oldH)) / 2) * fy
  const cx = (layer.x + layer.width / 2) * canvas.width + ux * c - uy * s,
    cy = (layer.y + layer.height / 2) * canvas.height + ux * s + uy * c
  return {
    x: (cx - w / 2) / canvas.width,
    y: (cy - h / 2) / canvas.height,
    width: w / canvas.width,
    height: h / canvas.height,
  }
}
