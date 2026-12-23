import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { LineElement, RectElement, ShapeType, TextElement, ToolType } from '../document/types'
import type { EditorDocument } from '../document/use-editor-document'

function svgCursor(svg: string, fallback: 'crosshair' | 'move') {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 12 12, ${fallback}`
}

const shapeCursor = svgCursor(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
    <g fill="none" stroke-linecap="round">
      <path d="M12 3v6m0 6v6M3 12h6m6 0h6" stroke="white" stroke-width="3"/>
      <path d="M12 3v6m0 6v6M3 12h6m6 0h6" stroke="black" stroke-width="1.5"/>
    </g>
  </svg>`,
  'crosshair',
)
const moveCursor = svgCursor(
  `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">
    <path fill="black" stroke="white" stroke-linejoin="round" d="M12 1l4 5h-3v5h5V8l5 4-5 4v-3h-5v5h3l-4 5-4-5h3v-5H6v3l-5-4 5-4v3h5V6H8z"/>
  </svg>`,
  'move',
)
const cursors: Record<ToolType, string> = {
  selection: moveCursor,
  freedraw: 'none',
  pen: 'none',
  eraser: 'none',
  rect: shapeCursor,
  arrow: shapeCursor,
}
const defaultStrokeWidths: Partial<Record<ToolType, number>> = {
  freedraw: 6,
  rect: 3,
}

export function useDrawingOptions(doc: EditorDocument) {
  const { t } = useI18n()
  const { canvasSize, setElements, setSelectedId, selectedElement } = doc
  const { snapshot } = doc.history

  const textEditRequest = useRef<string | null>(null)

  const [activeTool, setActiveTool] = useState<ToolType>('selection')
  const isBrushTool = activeTool === 'freedraw'

  const [activeShapeType, setActiveShapeType] = useState<ShapeType>('rect')

  const [customStrokeWidth, setBrushWidth] = useState<number>()
  const brushWidth = customStrokeWidth ?? defaultStrokeWidths[activeTool] ?? 20

  const [strokeRgba, setStrokeColor] = useState('rgba(239, 68, 68, 1)')

  const [brushLayerId, setBrushLayerId] = useState<string | null>(null)

  const clearActiveLayerFocus = useCallback(() => {
    setSelectedId(null)
    setBrushLayerId(null)
  }, [setSelectedId])

  const createTextElement = useCallback(
    (point: { x: number; y: number }, pastedText?: string) => {
      const id = `text-${Date.now()}`
      const element: TextElement = {
        id,
        type: 'text',
        x: point.x,
        y: point.y,
        text: pastedText ?? t('canvas.imageEditor.sampleText'),
        fontSize: 32,
        fontFamily: 'Open Sans',
        fontWeight: 400,
        fontStyle: 'normal',
        textAlign: 'center',
        letterSpacing: 0,
        lineHeight: 1.2,
        underline: false,
        strike: false,
        scaleX: 1,
        scaleY: 1,
        stroke: strokeRgba,
        strokeWidth: 1,
      }
      snapshot()
      setElements((prev) => [...prev, element])
      setSelectedId(id)
      if (pastedText !== undefined) return
      textEditRequest.current = id
    },
    [t, strokeRgba, snapshot, setElements, setSelectedId],
  )

  const handleToolSelect = useCallback(
    (tool: ToolType | 'text') => {
      if (tool !== 'eraser') {
        clearActiveLayerFocus()
      }
      if (tool === 'text') {
        const center = { x: canvasSize.width / 2, y: canvasSize.height / 2 }
        createTextElement(center)
        setActiveTool('selection')
        return
      }
      setActiveTool(tool)
    },
    [canvasSize.height, canvasSize.width, clearActiveLayerFocus, createTextElement],
  )

  const insertShape = (kind: ShapeType) => {
    const id = crypto.randomUUID()
    const x = canvasSize.width / 2
    const y = canvasSize.height / 2
    const height = kind === 'rect' ? 60 : 100
    const element: RectElement | LineElement =
      kind === 'line'
        ? {
            id,
            type: 'line',
            x1: x - 50,
            x2: x + 50,
            y1: y,
            y2: y,
            stroke: '#d9d9d9',
            strokeWidth: 2,
          }
        : {
            id,
            type: 'rect',
            shapeType: kind,
            x: x - 50,
            y: y - height / 2,
            width: 100,
            height,
            fill: '#d9d9d9',
            stroke: 'transparent',
            strokeWidth: 0,
          }
    handleToolSelect('selection')
    snapshot()
    setElements((previous) => [...previous, element])
    setSelectedId(id)
  }

  const canvasCursor = cursors[activeTool]
  useEffect(() => {
    if (selectedElement) setBrushLayerId(null)
    // 续画时沿用当前画笔，避免选中旧图层时覆盖下一笔的颜色。
    if (isBrushTool || !selectedElement || selectedElement.type === 'image') return
    if (selectedElement.stroke !== 'transparent') setStrokeColor(selectedElement.stroke)
  }, [selectedElement, isBrushTool])
  return {
    activeTool,
    setActiveTool,
    activeShapeType,
    setActiveShapeType,
    isBrushTool,
    brushWidth,
    setBrushWidth,
    strokeRgba,
    setStrokeColor,
    consumeTextEdit: () => {
      const id = textEditRequest.current
      textEditRequest.current = null
      return id
    },
    brushLayerId,
    setBrushLayerId,
    clearActiveLayerFocus,
    handleToolSelect,
    createTextElement,
    insertShape,
    canvasCursor,
  }
}
export type DrawingOptions = ReturnType<typeof useDrawingOptions>
