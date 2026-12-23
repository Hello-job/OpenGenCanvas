export type ToolType = 'selection' | 'freedraw' | 'rect' | 'arrow' | 'pen' | 'eraser'

export type ShapeType = 'rect' | 'circle' | 'line' | 'star' | 'triangle'

type EditorElementBase = {
  id: string
  stroke: string
  strokeWidth: number
  rotation?: number
  locked?: boolean
}

export type EraserStroke = {
  points: Array<{ x: number; y: number }>
  width: number
}

type InkElement = EditorElementBase & {
  points: Array<{
    x: number
    y: number
    move?: boolean
    stroke?: string
    strokeWidth?: number
    // 子路径起笔时已经发生的擦除次数，用于同层续画时恢复合成顺序。
    precedingErasers?: number
  }>
  eraserStrokes?: EraserStroke[]
}

export type PathElement = InkElement & { type: 'path' }

export type RectElement = EditorElementBase & {
  type: 'rect'
  x: number
  y: number
  width: number
  height: number
  fill: string | null
  cornerRadius?: number
  shapeType?: ShapeType
}

export type LineElement = EditorElementBase & {
  type: 'line' | 'arrow'
  x1: number
  y1: number
  x2: number
  y2: number
}

export type PenElement = InkElement & {
  type: 'pen'
  anchors?: Array<{
    x: number
    y: number
    in?: { x: number; y: number } | null
    out?: { x: number; y: number } | null
  }>
  closed?: boolean
}

export type PenDraft = {
  id: string
  anchors: NonNullable<PenElement['anchors']>
  closed: boolean
  stroke: string
  strokeWidth: number
}

export type TextElement = EditorElementBase & {
  type: 'text'
  x: number
  y: number
  text: string
  fontSize: number
  fontFamily: string
  fontWeight?: number
  fontStyle?: 'normal' | 'italic'
  textAlign?: 'left' | 'center' | 'right'
  letterSpacing?: number
  lineHeight?: number
  underline?: boolean
  strike?: boolean
  scaleX?: number
  scaleY?: number
}

export type ImageElement = EditorElementBase & {
  type: 'image'
  x: number
  y: number
  width: number
  height: number
  url: string
  opacity?: number
  flipX?: boolean
  flipY?: boolean
}

export type EditorElement =
  | PathElement
  | RectElement
  | LineElement
  | PenElement
  | TextElement
  | ImageElement

export type CanvasSize = { width: number; height: number }

export type EditorHistoryEntry = {
  aspect: string
  elements: EditorElement[]
  canvasSize: CanvasSize
  background: string
}
