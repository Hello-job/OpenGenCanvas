import type { components } from '@opengencanvas/contracts'
import { isRecord } from '@/pages/canvas/editor/nodes/draft-data'

const fields = new Set(
  'id type stroke strokeWidth rotation locked points eraserStrokes x y width height fill cornerRadius shapeType x1 y1 x2 y2 anchors closed text fontSize fontFamily fontWeight fontStyle textAlign letterSpacing lineHeight underline strike scaleX scaleY assetId opacity flipX flipY'.split(
    ' ',
  ),
)
const types = new Set(['image', 'text', 'rect', 'line', 'arrow', 'path', 'pen'])
const positiveSize = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 8192

export function readEditorDocument(
  value: unknown,
): components['schemas']['CanvasImageEditor'] | undefined {
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    !positiveSize(value.width) ||
    !positiveSize(value.height) ||
    typeof value.aspect !== 'string' ||
    value.aspect.length > 24 ||
    typeof value.background !== 'string' ||
    !/^(#[a-f\d]{3,8}|transparent|rgba?\([\d., %]+\))$/i.test(value.background) ||
    !Array.isArray(value.elements) ||
    value.elements.length > 256
  )
    return
  const ids = new Set<string>()
  for (const el of value.elements) {
    if (
      !isRecord(el) ||
      typeof el.id !== 'string' ||
      !el.id ||
      ids.has(el.id) ||
      !types.has(String(el.type)) ||
      !Object.keys(el).every((k) => fields.has(k)) ||
      (el.type === 'image' &&
        (typeof el.assetId !== 'string' ||
          !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(el.assetId)))
    )
      return
    ids.add(el.id)
  }
  if (new TextEncoder().encode(JSON.stringify(value)).length > 128 * 1024) return
  return structuredClone(value) as components['schemas']['CanvasImageEditor']
}
