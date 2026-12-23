import { Ellipse, FabricImage, Group, IText, Line, Polygon, Rect, type FabricObject } from 'fabric'
import type { EditorElement, LineElement, RectElement, TextElement } from '../document/types'
import {
  getBoundsCenter,
  normalizeRect,
  rotatePoint,
  scaleElement,
  translateElement,
} from '../document/geometry'
import { getBounds } from './element-bounds'
import { createInkObject } from './fabric-paths'

function shapeObject(el: RectElement) {
  const bounds = normalizeRect(el)
  const { x: left, y: top } = getBoundsCenter(bounds)
  const { width, height } = bounds
  const radius = Math.max(0, Math.min(el.cornerRadius ?? 0, width / 2, height / 2))
  const paint = {
    fill: el.fill,
    stroke: el.stroke,
    strokeWidth: el.strokeWidth,
    strokeLineCap: radius > 0 ? 'round' : 'butt',
    strokeLineJoin: radius > 0 ? 'round' : 'miter',
    strokeUniform: true,
    objectCaching: false,
  } as const
  switch (el.shapeType) {
    case 'circle':
      return new Ellipse({
        ...paint,
        left,
        top,
        rx: width / 2,
        ry: height / 2,
      })
    case 'line':
      return new Line([el.x, el.y, el.x + el.width, el.y + el.height], paint)
    case 'triangle':
      return new Polygon(
        [
          { x: left, y: bounds.y },
          { x: bounds.x + width, y: bounds.y + height },
          { x: bounds.x, y: bounds.y + height },
        ],
        paint,
      )
    case 'star': {
      const radius = Math.min(width, height) / 2
      return new Polygon(
        Array.from({ length: 10 }, (_, i) => {
          const angle = (i * Math.PI) / 5 - Math.PI / 2
          const r = i % 2 ? radius * 0.4 : radius
          return {
            x: left + r * Math.cos(angle),
            y: top + r * Math.sin(angle),
          }
        }),
        paint,
      )
    }
    default: {
      return new Rect({
        ...paint,
        left,
        top,
        width,
        height,
        rx: radius,
        ry: radius,
      })
    }
  }
}

function lineObject(el: LineElement) {
  const paint = {
    stroke: el.stroke,
    strokeWidth: el.strokeWidth,
    strokeUniform: true,
    objectCaching: false,
  }
  if (el.type === 'line')
    return new Line([el.x1, el.y1, el.x2, el.y2], {
      ...paint,
      strokeLineCap: 'round',
    })
  const angle = Math.atan2(el.y2 - el.y1, el.x2 - el.x1)
  const length = Math.max(10, el.strokeWidth * 2.5)
  const spread = Math.atan2(Math.max(6, el.strokeWidth * 2) / 2, length)
  const base = Math.max(2, length - el.strokeWidth * 0.6)
  const back = (distance: number, direction: number) => ({
    x: el.x2 - distance * Math.cos(direction),
    y: el.y2 - distance * Math.sin(direction),
  })
  const end = back(base, angle)
  return new Group(
    [
      new Line([el.x1, el.y1, end.x, end.y], paint),
      new Polygon(
        [{ x: el.x2, y: el.y2 }, back(length, angle - spread), back(length, angle + spread)],
        { fill: el.stroke, strokeWidth: 0 },
      ),
    ],
    { objectCaching: false },
  )
}

function textObject(el: TextElement) {
  const text = new IText(el.text, {
    fontFamily: el.fontFamily,
    fontSize: el.fontSize,
    fontWeight: el.fontWeight ?? 400,
    fontStyle: el.fontStyle ?? 'normal',
    textAlign: el.textAlign ?? 'left',
    underline: el.underline,
    linethrough: el.strike,
    charSpacing: (1000 * (el.letterSpacing ?? 0)) / el.fontSize,
    fill: el.stroke,
    strokeWidth: 0,
    objectCaching: false,
    scaleX: el.scaleX ?? 1,
    scaleY: el.scaleY ?? 1,
  })
  // 文档以首行基线定位，并以字号为行高单位。Fabric 的行框还包含字体留白。
  text.set('lineHeight', (el.lineHeight ?? 1.2) / text._fontSizeMult)
  text.initDimensions()
  positionText(text, el)
  return text
}

function positionText(text: IText, el: TextElement) {
  const alignment = { left: 0.5, center: 0, right: -0.5 }[el.textAlign ?? 'left']
  const baseline = (text.getHeightOfLine(0) / text.lineHeight) * (1 - text._fontSizeFraction)
  text.set({
    left: el.x + alignment * text.width * (el.scaleX ?? 1),
    top: el.y + (text.height / 2 - baseline) * (el.scaleY ?? 1),
  })
}

export function positionEditingText(text: IText, el: TextElement) {
  positionText(text, el)
  if (el.rotation) {
    const pivot = getBoundsCenter(getBounds({ ...el, text: text.text }))
    const center = rotatePoint(text.getCenterPoint(), pivot, (el.rotation * Math.PI) / 180)
    text.set({ left: center.x, top: center.y })
  }
  text.setCoords()
  text.updateTextareaPosition()
}

function layerObject(el: EditorElement, image?: HTMLImageElement): FabricObject {
  switch (el.type) {
    case 'rect':
      return shapeObject(el)
    case 'line':
    case 'arrow':
      return lineObject(el)
    case 'path':
    case 'pen':
      return createInkObject(el)
    case 'text':
      return textObject(el)
    case 'image': {
      const left = el.x + el.width / 2
      const top = el.y + el.height / 2
      if (!image)
        return new Rect({
          left,
          top,
          width: Math.abs(el.width),
          height: Math.abs(el.height),
          fill: null,
          strokeWidth: 0,
        })
      return new FabricImage(image, {
        left,
        top,
        scaleX: Math.abs(el.width) / image.naturalWidth,
        scaleY: Math.abs(el.height) / image.naturalHeight,
        flipX: el.flipX,
        flipY: el.flipY,
        opacity: el.opacity ?? 1,
        strokeWidth: 0,
        objectCaching: false,
      })
    }
  }
}

export function createFabricLayer(element: EditorElement, image?: HTMLImageElement) {
  const object = layerObject(element, image)
  const pivot = getBoundsCenter(getBounds(element))
  const center = object.getCenterPoint()
  const angle = element.rotation ?? 0
  const start = rotatePoint(center, pivot, (angle * Math.PI) / 180)
  object.set({
    left: start.x,
    top: start.y,
    angle,
    selectable: !element.locked,
    evented: !element.locked,
    lockScalingFlip: true,
    lockSkewingX: true,
    lockSkewingY: true,
    transparentCorners: false,
    cornerColor: 'white',
    cornerStrokeColor: '#93c5fd',
    borderColor: '#93c5fd',
    perPixelTargetFind:
      element.type === 'path' ||
      element.type === 'pen' ||
      element.type === 'line' ||
      element.type === 'arrow',
  })
  object.setCoords()
  return {
    element,
    image,
    object,
    pivot,
    start,
    scaleX: object.scaleX,
    scaleY: object.scaleY,
  }
}

export type FabricLayer = ReturnType<typeof createFabricLayer>

export function readLayerTransform(layer: FabricLayer): EditorElement {
  const { object, element, pivot, start } = layer
  const position = object.getCenterPoint()
  // 多选只开放平移，子对象的位置需要从选择组换算回画布。
  const dx = position.x - start.x
  const dy = position.y - start.y
  const angle = object.angle
  const sx = object.scaleX / layer.scaleX
  const sy = object.scaleY / layer.scaleY
  if (
    object.group ||
    (Math.abs(sx - 1) < 1e-10 && Math.abs(sy - 1) < 1e-10 && angle === (element.rotation ?? 0))
  ) {
    if (Math.abs(dx) < 1e-8 && Math.abs(dy) < 1e-8) return element
    return translateElement(element, dx, dy)
  }
  const scaled = { ...scaleElement(element, sx, sy, pivot), rotation: angle }
  // 笔宽、箭头和字形留白都属于文档样式，不能将 Fabric 选框的缩放比例直接当作新轴心。
  const restored = createFabricLayer(scaled, layer.image).object
  const center = restored.getCenterPoint()
  restored.dispose()
  return translateElement(scaled, position.x - center.x, position.y - center.y)
}
