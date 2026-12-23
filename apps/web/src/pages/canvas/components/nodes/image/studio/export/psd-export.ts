import { writePsd, type Layer, type LayerTextData } from 'ag-psd'
import type { CanvasSize, EditorElement, TextElement } from '../document/types'
import { parseColorToRgba } from '../document/colors'
import { getBoundsCenter, rotatePoint } from '../document/geometry'
import { getBounds } from '../fabric/element-bounds'
import { createBitmap, renderableLayer, type LoadEditorImage } from '../fabric/render-document'

function editableText(el: TextElement): LayerTextData {
  const angle = ((el.rotation ?? 0) * Math.PI) / 180
  const baseline = rotatePoint(el, getBoundsCenter(getBounds(el)), angle)
  const sx = el.scaleX ?? 1
  const sy = el.scaleY ?? 1
  const color = parseColorToRgba(el.stroke)
  return {
    text: el.text,
    transform: [
      sx * Math.cos(angle),
      sx * Math.sin(angle),
      -sy * Math.sin(angle),
      sy * Math.cos(angle),
      baseline.x,
      baseline.y,
    ],
    paragraphStyle: { justification: el.textAlign ?? 'left' },
    style: {
      font: { name: el.fontFamily },
      fontSize: el.fontSize,
      fillColor: { ...color, a: Math.round(color.a * 255) },
      fauxBold: (el.fontWeight ?? 400) >= 600,
      fauxItalic: el.fontStyle === 'italic',
      underline: Boolean(el.underline),
      strikethrough: Boolean(el.strike),
      tracking: Math.round((1000 * (el.letterSpacing ?? 0)) / el.fontSize),
      autoLeading: false,
      leading: el.fontSize * (el.lineHeight ?? 1.2),
    },
  }
}

export async function exportEditorPsd(
  size: CanvasSize,
  background: string,
  elements: EditorElement[],
  loadImage: LoadEditorImage,
) {
  const composite = createBitmap(size)
  const backdrop = createBitmap(size)
  backdrop.ctx.fillStyle = background
  backdrop.ctx.fillRect(0, 0, size.width, size.height)
  composite.ctx.drawImage(backdrop.canvas, 0, 0)
  const children: Layer[] = [{ name: 'Background', canvas: backdrop.canvas }]
  for (const el of elements) {
    const object = await renderableLayer(el, loadImage)
    const bounds = object.getBoundingRect()
    const left = Math.max(0, Math.floor(bounds.left) - 1)
    const top = Math.max(0, Math.floor(bounds.top) - 1)
    const right = Math.min(size.width, Math.ceil(bounds.left + bounds.width) + 1)
    const bottom = Math.min(size.height, Math.ceil(bounds.top + bounds.height) + 1)
    const layer: Layer = { name: el.type, left, top }
    if (right > left && bottom > top) {
      const bitmap = createBitmap({
        width: right - left,
        height: bottom - top,
      })
      bitmap.ctx.translate(-left, -top)
      object.render(bitmap.ctx)
      layer.canvas = bitmap.canvas
      // 直接绘制合成预览，避免半透明边缘在逐层转成位图后多做一次取整。
      object.render(composite.ctx)
    }
    object.dispose()
    if (el.type === 'text') {
      layer.name = el.text
      layer.text = editableText(el)
    }
    children.push(layer)
  }
  const buffer = writePsd({ ...size, canvas: composite.canvas, children })
  return new Blob([buffer], { type: 'application/octet-stream' })
}
