import React, { useRef, useState } from 'react'
import { flattenInkRotation, getBounds } from '../fabric/element-bounds'
import { getBoundsCenter, rotatePoint } from '../document/geometry'
import type { EraserStroke, LineElement, PathElement, RectElement } from '../document/types'
import type { EditorDocument } from '../document/use-editor-document'
import type { DrawingOptions } from './use-drawing-options'
import type { PenTool } from './use-pen-tool'

type EraserGesture = {
  mode: 'erase'
  elementId: string
  clientX: number
  clientY: number
  stroke: EraserStroke
  preview?: (point: EraserStroke['points'][number]) => void
}

export function useDrawingGestures(
  doc: EditorDocument,
  options: DrawingOptions,
  pen: PenTool,
  cropping: boolean,
) {
  const {
    elements,
    setElements,
    selectedId,
    selectedElement,
    setSelectedId,
    canvasSize,
    penDraft,
  } = doc
  const { snapshot } = doc.history
  const {
    activeTool,
    activeShapeType,
    brushLayerId,
    setBrushLayerId,
    isBrushTool,
    brushWidth,
    strokeRgba,
  } = options
  const dragRef = useRef<
    | EraserGesture
    | {
        mode: 'draw'
        elementId: string
        origin: { x: number; y: number }
        isLine: boolean
        clearSelection: boolean
      }
    | null
  >(null)

  const [isDrawingLayer, setIsDrawingLayer] = useState(false)

  const [guideLine, setGuideLine] = useState<{
    type: 'horizontal' | 'vertical'
    x: number
    y: number
  } | null>(null)

  const currentShapeLayerIdRef = useRef<string | null>(null)

  const getPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const scaleX = canvasSize.width / rect.width
    const scaleY = canvasSize.height / rect.height
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    }
  }

  const commitBrushStroke = (points: PathElement['points'], color: string, width: number) => {
    if (!points.length) return
    const candidate = elements.find((el) => el.id === (selectedId ?? brushLayerId))
    const stroke: PathElement['points'] = [
      { ...points[0], move: true, stroke: color, strokeWidth: width },
      ...points.slice(1),
    ]
    snapshot()
    if (candidate?.type === 'path' && !candidate.locked) {
      const layer = flattenInkRotation(candidate)
      if (layer.eraserStrokes?.length) stroke[0].precedingErasers = layer.eraserStrokes.length
      setElements((prev) =>
        prev.map((el) =>
          el.id === layer.id ? { ...layer, points: [...layer.points, ...stroke] } : el,
        ),
      )
      setSelectedId(layer.id)
    } else {
      const id = crypto.randomUUID()
      setElements((prev) => [
        ...prev,
        { id, type: 'path', stroke: color, strokeWidth: width, points: stroke },
      ])
      setSelectedId(null)
      setBrushLayerId(id)
    }
  }

  const handlePointerDown = (
    event: React.PointerEvent<HTMLDivElement>,
    hitId?: string,
    beginPreview?: (id: string, stroke: EraserStroke) => EraserGesture['preview'],
  ) => {
    if (event.button !== 0 || event.isPrimary === false) return
    if (cropping || activeTool === 'selection' || activeTool === 'freedraw') return
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.setPointerCapture(event.pointerId)
    }
    const point = getPointer(event)

    if (activeTool === 'pen') {
      pen.addAnchor(point)
      return
    }

    if (activeTool === 'eraser') {
      const target = [selectedId, brushLayerId, hitId]
        .map((id) => elements.find((el) => el.id === id))
        .find((el) => el && !el.locked && (el.type === 'path' || el.type === 'pen'))
      if (!target || (target.type !== 'path' && target.type !== 'pen')) return
      const stroke = { points: [point], width: brushWidth }
      dragRef.current = {
        mode: 'erase',
        elementId: target.id,
        stroke,
        preview: beginPreview?.(target.id, stroke),
        clientX: event.clientX,
        clientY: event.clientY,
      }
      return
    }

    snapshot()
    if (activeTool === 'rect') {
      setIsDrawingLayer(true)
      const existing = elements.find((el) => el.id === currentShapeLayerIdRef.current)
      const createdNewLayer = existing?.type !== 'rect' || existing.shapeType !== activeShapeType
      const element: RectElement = {
        id: crypto.randomUUID(),
        type: 'rect',
        x: point.x,
        y: point.y,
        width: 0,
        height: 0,
        fill: activeShapeType === 'star' ? strokeRgba : null,
        stroke: strokeRgba,
        strokeWidth: brushWidth,
        cornerRadius: 0,
        shapeType: activeShapeType,
      }
      currentShapeLayerIdRef.current = element.id
      setElements((prev) => [...prev, element])
      setSelectedId(element.id)
      dragRef.current = {
        mode: 'draw',
        elementId: element.id,
        origin: point,
        isLine: activeShapeType === 'line',
        clearSelection: createdNewLayer,
      }
      return
    }

    const element: LineElement = {
      id: `line-${Date.now()}`,
      type: activeTool,
      x1: point.x,
      y1: point.y,
      x2: point.x,
      y2: point.y,
      stroke: strokeRgba,
      strokeWidth: brushWidth,
    }
    setElements((prev) => [...prev, element])
    dragRef.current = {
      mode: 'draw',
      elementId: element.id,
      origin: point,
      isLine: true,
      clearSelection: false,
    }
  }

  const appendEraserPoint = (drag: EraserGesture, event: React.PointerEvent<HTMLDivElement>) => {
    // 画板缩放会改变文档坐标，原地松手时保留最后一次预览。
    if (drag.clientX === event.clientX && drag.clientY === event.clientY) return
    drag.clientX = event.clientX
    drag.clientY = event.clientY
    const point = getPointer(event)
    drag.stroke.points.push(point)
    drag.preview?.(point)
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.isPrimary === false) return
    if (activeTool === 'selection' || activeTool === 'freedraw') return

    if (activeTool === 'pen') {
      pen.trackPointer(getPointer(event))
      return
    }

    const drag = dragRef.current
    if (!drag) return
    if (drag.mode === 'erase') {
      appendEraserPoint(drag, event)
      return
    }
    const point = getPointer(event)
    const { elementId, origin, isLine } = drag
    let width = point.x - origin.x
    let height = point.y - origin.y
    let guide: typeof guideLine = null
    if (event.shiftKey && isLine) {
      if (Math.abs(width) > Math.abs(height)) {
        height = 0
        guide = { type: 'horizontal', ...origin }
      } else {
        width = 0
        guide = { type: 'vertical', ...origin }
      }
    } else if (event.shiftKey) {
      const size = Math.max(Math.abs(width), Math.abs(height))
      width = width >= 0 ? size : -size
      height = height >= 0 ? size : -size
    }
    setGuideLine(guide)
    setElements((previous) =>
      previous.map((layer) => {
        if (layer.id !== elementId) return layer
        if (layer.type === 'rect') return { ...layer, width, height }
        if (layer.type === 'arrow' || layer.type === 'line')
          return { ...layer, x2: origin.x + width, y2: origin.y + height }
        return layer
      }),
    )
  }

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.isPrimary === false) return
    const drag = dragRef.current
    if (drag?.mode === 'draw') {
      setIsDrawingLayer(false)
      setGuideLine(null)
      if (drag.clearSelection) setSelectedId(null)
    }
    if (drag?.mode === 'erase') {
      if (event.type !== 'pointercancel') appendEraserPoint(drag, event)
      const layer = elements.find((el) => el.id === drag.elementId)
      if ((layer?.type === 'path' || layer?.type === 'pen') && !layer.locked) {
        let stroke = drag.stroke
        if (layer.rotation) {
          const center = getBoundsCenter(getBounds(layer))
          const angle = (-layer.rotation * Math.PI) / 180
          stroke = {
            ...stroke,
            points: stroke.points.map((pt) => rotatePoint(pt, center, angle)),
          }
        }
        snapshot()
        const next = {
          ...layer,
          eraserStrokes: [...(layer.eraserStrokes ?? []), stroke],
        }
        setElements((prev) => prev.map((el) => (el.id === layer.id ? next : el)))
      }
    }
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const showDrawToolbar =
    isBrushTool ||
    ((activeTool === 'pen' || activeTool === 'rect' || activeTool === 'arrow') &&
      (!selectedElement || isDrawingLayer || (activeTool === 'pen' && Boolean(penDraft))))

  const showLayerToolbar = Boolean(selectedElement) && !isDrawingLayer && !isBrushTool

  return {
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    commitBrushStroke,
    guideLine,
    showDrawToolbar,
    showLayerToolbar,
  }
}
