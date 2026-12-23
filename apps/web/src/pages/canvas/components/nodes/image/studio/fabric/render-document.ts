import { createFabricLayer } from './fabric-layer'
import type { CanvasSize, EditorElement } from '../document/types'
import { resolveThumbnailTransform } from '../document/geometry'

export type LoadEditorImage = (url: string) => Promise<HTMLImageElement>

export async function renderableLayer(el: EditorElement, loadImage: LoadEditorImage) {
  const image = el.type === 'image' ? await loadImage(el.url) : undefined
  return createFabricLayer(el, image).object
}

export function createBitmap(size: CanvasSize) {
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D unavailable')
  return { canvas, ctx }
}

export async function renderEditorDocument(
  size: CanvasSize,
  background: string | null,
  elements: EditorElement[],
  loadImage: LoadEditorImage,
  multiplier: number,
) {
  const { canvas, ctx } = createBitmap({
    width: Math.max(1, Math.round(size.width * multiplier)),
    height: Math.max(1, Math.round(size.height * multiplier)),
  })
  if (background) {
    ctx.fillStyle = background
    ctx.fillRect(0, 0, canvas.width, canvas.height)
  }
  ctx.scale(multiplier, multiplier)
  for (const el of elements) {
    const object = await renderableLayer(el, loadImage)
    object.render(ctx)
    object.dispose()
  }
  return canvas
}

export const renderElementThumbnail = async (
  el: EditorElement,
  background: string,
  loadImage: LoadEditorImage,
) => {
  const object = await renderableLayer(el, loadImage)
  const { left: x, top: y, width, height } = object.getBoundingRect()
  const bounds = { x, y, width, height }
  const size = 64
  const { canvas: thumbCanvas, ctx } = createBitmap({
    width: size,
    height: size,
  })
  ctx.fillStyle = background
  ctx.globalAlpha = 0.15
  ctx.fillRect(0, 0, size, size)
  ctx.globalAlpha = 1
  const padding = 6
  const { scale, offsetX, offsetY } = resolveThumbnailTransform(bounds, size, padding)
  ctx.save()
  ctx.translate(offsetX, offsetY)
  ctx.scale(scale, scale)
  object.render(ctx)
  object.dispose()
  ctx.restore()
  return thumbCanvas.toDataURL('image/png')
}
