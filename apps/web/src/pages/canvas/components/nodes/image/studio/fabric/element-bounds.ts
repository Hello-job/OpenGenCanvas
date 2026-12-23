import type { EditorElement, PathElement, PenElement, TextElement } from '../document/types'
import { getBoundsCenter, normalizeRect, rotatePoint, transformInk } from '../document/geometry'
import { sampleBezierPoints } from '../document/ink-paths'

export const getBounds = (el: EditorElement) => {
  if (el.type === 'rect') return normalizeRect(el)
  if (el.type === 'image') return { x: el.x, y: el.y, width: el.width, height: el.height }
  if (el.type === 'line' || el.type === 'arrow') {
    return {
      x: Math.min(el.x1, el.x2),
      y: Math.min(el.y1, el.y2),
      width: Math.abs(el.x2 - el.x1),
      height: Math.abs(el.y2 - el.y1),
    }
  }
  if (el.type === 'text') {
    const metrics = getTextMetrics(el)
    return getTextBounds(el, metrics)
  }
  if (el.type === 'path' || el.type === 'pen') {
    if (el.type === 'pen' && el.anchors && el.anchors.length > 0) {
      const samples = sampleBezierPoints(el.anchors, el.closed)
      if (samples.length === 0) return { x: 0, y: 0, width: 0, height: 0 }
      let minX = samples[0].x
      let minY = samples[0].y
      let maxX = samples[0].x
      let maxY = samples[0].y
      for (let i = 1; i < samples.length; i += 1) {
        const pt = samples[i]
        if (pt.x < minX) minX = pt.x
        if (pt.y < minY) minY = pt.y
        if (pt.x > maxX) maxX = pt.x
        if (pt.y > maxY) maxY = pt.y
      }
      // 考虑线条粗细，扩展边界
      const halfStroke = (el.strokeWidth ?? 1) / 2
      return {
        x: minX - halfStroke,
        y: minY - halfStroke,
        width: maxX - minX + el.strokeWidth,
        height: maxY - minY + el.strokeWidth,
      }
    }
    if (el.points.length === 0) return { x: 0, y: 0, width: 0, height: 0 }
    let minX = el.points[0].x
    let minY = el.points[0].y
    let maxX = el.points[0].x
    let maxY = el.points[0].y
    // 获取路径中最大的 strokeWidth
    let maxStrokeWidth = el.strokeWidth ?? 1
    for (let i = 0; i < el.points.length; i += 1) {
      const pt = el.points[i]
      if (pt.x < minX) minX = pt.x
      if (pt.y < minY) minY = pt.y
      if (pt.x > maxX) maxX = pt.x
      if (pt.y > maxY) maxY = pt.y
      // 路径点可能有不同的 strokeWidth
      if (pt.strokeWidth && pt.strokeWidth > maxStrokeWidth) {
        maxStrokeWidth = pt.strokeWidth
      }
    }
    // 考虑线条粗细，扩展边界
    const halfStroke = maxStrokeWidth / 2
    return {
      x: minX - halfStroke,
      y: minY - halfStroke,
      width: maxX - minX + maxStrokeWidth,
      height: maxY - minY + maxStrokeWidth,
    }
  }
  return { x: 0, y: 0, width: 0, height: 0 }
}

const buildFontString = (
  fontSize: number,
  fontFamily: string,
  fontWeight?: number,
  fontStyle?: string,
) => {
  const weight = fontWeight ?? 400
  const style = fontStyle ?? 'normal'
  return `${style} ${weight} ${fontSize}px ${fontFamily}`
}

const measureTextWidth = (
  text: string,
  fontSize: number,
  fontFamily: string,
  fontWeight?: number,
  fontStyle?: string,
  letterSpacing?: number,
) => {
  if (typeof document === 'undefined') return text.length * fontSize
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx) return text.length * fontSize
  ctx.font = buildFontString(fontSize, fontFamily, fontWeight, fontStyle)
  const baseWidth = ctx.measureText(text).width
  const spacing = letterSpacing ?? 0
  const extra = spacing > 0 ? spacing * Math.max(0, text.length - 1) : 0
  return baseWidth + extra
}

const getTextLines = (text: string) => text.split('\n')

const getTextMetrics = (el: TextElement) => {
  const fontSize = el.fontSize
  const fontFamily = el.fontFamily
  const fontWeight = el.fontWeight ?? 400
  const fontStyle = el.fontStyle ?? 'normal'
  const letterSpacing = el.letterSpacing ?? 0
  const lines = getTextLines(el.text || '')
  let width = 0
  let ascent = 0
  let descent = 0
  let left = 0
  let right = 0
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.font = buildFontString(fontSize, fontFamily, fontWeight, fontStyle)
      lines.forEach((line) => {
        const metrics = ctx.measureText(line || ' ')
        const baseWidth = metrics.width
        const leftBox = Math.max(0, metrics.actualBoundingBoxLeft ?? 0)
        const rightBox = Math.max(0, metrics.actualBoundingBoxRight ?? baseWidth)
        const extra = letterSpacing > 0 ? letterSpacing * Math.max(0, (line || '').length - 1) : 0
        width = Math.max(width, leftBox + rightBox + extra)
        left = Math.max(left, leftBox)
        right = Math.max(right, rightBox)
        ascent = Math.max(ascent, metrics.actualBoundingBoxAscent ?? fontSize * 0.8)
        descent = Math.max(descent, metrics.actualBoundingBoxDescent ?? fontSize * 0.2)
      })
    }
  }
  if (!width) {
    lines.forEach((line) => {
      width = Math.max(
        width,
        measureTextWidth(line, fontSize, fontFamily, fontWeight, fontStyle, letterSpacing),
      )
    })
    ascent = fontSize * 0.8
    descent = fontSize * 0.2
    left = 0
    right = width
  }
  const lineHeightPx = fontSize * (el.lineHeight ?? 1.2)
  const height = lineHeightPx * Math.max(1, lines.length)
  return { width, height, lineHeightPx, lines, ascent, descent, left, right }
}

const getTextBounds = (
  el: TextElement,
  metrics: {
    width: number
    height: number
    lineHeightPx: number
    ascent?: number
    descent?: number
    left?: number
  },
) => {
  const scaleX = Math.abs(el.scaleX ?? 1)
  const scaleY = Math.abs(el.scaleY ?? 1)
  const width = metrics.width * scaleX
  const height = metrics.height * scaleY
  const align = el.textAlign ?? 'left'
  const leftBox = metrics.left ?? 0
  let anchorX = leftBox
  if (align === 'center') anchorX = leftBox + metrics.width / 2
  if (align === 'right') anchorX = leftBox + metrics.width
  const x = el.x - anchorX * scaleX
  const leading = Math.max(
    0,
    (metrics.lineHeightPx - ((metrics.ascent ?? el.fontSize) + (metrics.descent ?? 0))) / 2,
  )
  const anchorY = ((metrics.ascent ?? el.fontSize) + leading) * scaleY
  const y = el.y - anchorY
  return { x, y, width, height }
}

export function flattenInkRotation<T extends PathElement | PenElement>(el: T): T {
  if (!el.rotation) return el
  const center = getBoundsCenter(getBounds(el))
  const angle = (el.rotation * Math.PI) / 180
  return {
    ...transformInk(el, (point) => rotatePoint(point, center, angle)),
    rotation: 0,
  }
}
