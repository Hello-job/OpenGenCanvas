import type * as Fabric from 'fabric'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Canvas as FabricCanvas, IText as FabricIText, Rect as FabricRect } from 'fabric'
import type { AnnotationController, AnnotationTool } from '@/types/image-annotation'
import {
  buildAnnotationBrushCursor,
  getFabricSelectionObjects,
  isFabricTextObject,
  serializeAnnotationCanvas,
  type FabricSnapshot,
} from '@/pages/canvas/editor/image/annotation/fabric'

interface UseAnnotationControllerOptions {
  open: boolean
  sourceImageUrl: string
  ratio: number
  locked: boolean
}

const DEFAULT_COLOR = '#ff0000'
const DEFAULT_STROKE_WIDTH = 3
const DEFAULT_FONT_SIZE = 24

export function useAnnotationController({
  open,
  sourceImageUrl,
  ratio,
  locked,
}: UseAnnotationControllerOptions): AnnotationController {
  const [tool, setTool] = useState<AnnotationTool>('brush')
  const [color, setColorState] = useState(DEFAULT_COLOR)
  const [strokeWidth, setStrokeWidthState] = useState(DEFAULT_STROKE_WIDTH)
  const [error, setError] = useState('')
  const [restoring, setRestoring] = useState(false)
  const lockedRef = useRef(locked)
  const [ready, setReady] = useState(false)
  const [hasAnnotations, setHasAnnotations] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const fabricCanvasRef = useRef<FabricCanvas | null>(null)
  const fabricModuleRef = useRef<typeof Fabric | null>(null)
  const toolRef = useRef(tool)
  const colorRef = useRef(color)
  const strokeWidthRef = useRef(strokeWidth)
  const undoStackRef = useRef<FabricSnapshot[]>([])
  const redoStackRef = useRef<FabricSnapshot[]>([])
  const currentSnapshotRef = useRef<FabricSnapshot>('')
  const restoringRef = useRef(false)
  const draftRectRef = useRef<FabricRect | null>(null)
  const rectStartRef = useRef<{ x: number; y: number } | null>(null)

  useLayoutEffect(() => {
    lockedRef.current = locked
    toolRef.current = tool
    colorRef.current = color
    strokeWidthRef.current = strokeWidth
  }, [locked, tool, color, strokeWidth])

  const commitChange = useCallback(() => {
    const canvas = fabricCanvasRef.current
    if (!canvas || restoringRef.current || lockedRef.current) return
    const nextSnapshot = serializeAnnotationCanvas(canvas)
    if (nextSnapshot === currentSnapshotRef.current) return
    undoStackRef.current.push(currentSnapshotRef.current)
    if (undoStackRef.current.length > 50) undoStackRef.current.shift()
    redoStackRef.current = []
    currentSnapshotRef.current = nextSnapshot
    setHasAnnotations(canvas.getObjects().length > 0)
  }, [])

  const restoreSnapshot = useCallback(async (snapshot: FabricSnapshot) => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    restoringRef.current = true
    setRestoring(true)
    try {
      canvas.discardActiveObject()
      await canvas.loadFromJSON(snapshot)
      const selectable = toolRef.current === 'select'
      canvas.selection = selectable
      canvas.skipTargetFind = !selectable
      canvas.getObjects().forEach((object) => {
        object.selectable = selectable
        object.evented = selectable
        if (isFabricTextObject(object)) {
          const text = object as FabricIText
          text.hiddenTextareaContainer = containerRef.current
        }
      })
      canvas.requestRenderAll()
      currentSnapshotRef.current = snapshot
      setHasAnnotations(canvas.getObjects().length > 0)
    } catch {
      setError('标注历史恢复失败，请关闭工具重试')
    } finally {
      setRestoring(false)
      restoringRef.current = false
    }
  }, [])

  useEffect(() => {
    if (!open) {
      setReady(false)
      setHasAnnotations(false)
      return
    }
    setTool('brush')
    setColorState(DEFAULT_COLOR)
    setStrokeWidthState(DEFAULT_STROKE_WIDTH)
  }, [open, sourceImageUrl])

  useEffect(() => {
    if (!open) return

    let cancelled = false
    let canvas: FabricCanvas | null = null

    void import('fabric')
      .then((fabric) => {
        if (cancelled || !canvasRef.current || !containerRef.current) return

        fabricModuleRef.current = fabric
        canvas = new fabric.Canvas(canvasRef.current, {
          enableRetinaScaling: false,
          enablePointerEvents: true,
          renderOnAddRemove: true,
          preserveObjectStacking: true,
          selection: false,
        })
        fabricCanvasRef.current = canvas
        undoStackRef.current = []
        redoStackRef.current = []
        currentSnapshotRef.current = serializeAnnotationCanvas(canvas)

        canvas.on('before:path:created', ({ path }) => {
          path.set({
            fill: null,
            stroke: colorRef.current,
            strokeWidth: strokeWidthRef.current,
            strokeLineCap: 'round',
            strokeLineJoin: 'round',
            objectCaching: false,
          })
        })

        canvas.on('path:created', ({ path }) => {
          path.set({ selectable: true, evented: true })
          commitChange()
        })
        canvas.on('object:modified', commitChange)
        canvas.on('text:editing:exited', ({ target }) => {
          const text = target as FabricIText
          if (!text.text?.trim()) {
            canvas?.remove(text)
          }
          commitChange()
        })

        canvas.on('mouse:down', ({ e }) => {
          if (!canvas || lockedRef.current || restoringRef.current) return
          if (toolRef.current === 'text') {
            const point = canvas.getScenePoint(e)
            const text = new fabric.IText('输入文字', {
              // Keep Fabric's text input inside the dialog's focus scope.
              hiddenTextareaContainer: containerRef.current,
              left: point.x,
              top: point.y,
              originX: 'left',
              originY: 'top',
              fill: colorRef.current,
              fontFamily: 'sans-serif',
              fontSize: DEFAULT_FONT_SIZE,
              fontWeight: 600,
              editingBorderColor: '#dddddd',
              borderColor: '#dddddd',
              cornerColor: '#ffffff',
              cornerStrokeColor: '#dddddd',
              transparentCorners: false,
            })
            canvas.add(text)
            canvas.setActiveObject(text)
            setTool('select')
            text.enterEditing()
            text.selectAll()
            canvas.requestRenderAll()
            return
          }
          if (toolRef.current !== 'rect') return
          const point = canvas.getScenePoint(e)
          rectStartRef.current = { x: point.x, y: point.y }
          const rect = new fabric.Rect({
            left: point.x,
            top: point.y,
            originX: 'left',
            originY: 'top',
            width: 1,
            height: 1,
            fill: 'transparent',
            stroke: colorRef.current,
            strokeWidth: strokeWidthRef.current,
            strokeUniform: true,
            selectable: false,
            evented: false,
            objectCaching: false,
          })
          draftRectRef.current = rect
          canvas.add(rect)
        })

        canvas.on('mouse:move', ({ e }) => {
          const start = rectStartRef.current
          const rect = draftRectRef.current
          if (!canvas || !start || !rect) return
          const point = canvas.getScenePoint(e)
          rect.set({
            left: Math.min(start.x, point.x),
            top: Math.min(start.y, point.y),
            width: Math.abs(point.x - start.x),
            height: Math.abs(point.y - start.y),
          })
          rect.setCoords()
          canvas.requestRenderAll()
        })

        canvas.on('mouse:up', () => {
          const rect = draftRectRef.current
          if (!canvas || !rect) return
          if (rect.width < 3 || rect.height < 3) {
            canvas.remove(rect)
          } else {
            rect.set({ selectable: true, evented: true })
            commitChange()
          }
          draftRectRef.current = null
          rectStartRef.current = null
          canvas.requestRenderAll()
        })

        // Stable logical coordinates preserve local undo when the window changes size.
        const width = Math.max(1, Math.round(640 * Math.min(1, ratio)))
        const height = Math.max(1, Math.round(640 * Math.min(1, 1 / ratio)))
        canvas.setDimensions({ width, height })
        canvas.wrapperEl.style.position = 'absolute'
        canvas.wrapperEl.style.inset = '0'
        canvas.wrapperEl.style.width = '100%'
        canvas.wrapperEl.style.height = '100%'
        for (const el of [canvas.upperCanvasEl, canvas.lowerCanvasEl]) {
          el.style.width = '100%'
          el.style.height = '100%'
          el.style.touchAction = 'none'
        }
        canvas.requestRenderAll()
        setReady(true)
      })
      .catch(() => {
        if (!cancelled) setError('标注工具加载失败')
      })

    return () => {
      cancelled = true
      setReady(false)
      draftRectRef.current = null
      rectStartRef.current = null
      undoStackRef.current = []
      redoStackRef.current = []
      if (canvas) {
        void canvas.dispose()
      }
      if (fabricCanvasRef.current === canvas) {
        fabricCanvasRef.current = null
      }
      fabricModuleRef.current = null
    }
  }, [commitChange, open, sourceImageUrl, ratio])

  useEffect(() => {
    const canvas = fabricCanvasRef.current
    const fabric = fabricModuleRef.current
    if (!open || !canvas || !fabric) return

    const selectable = !locked && !restoring && tool === 'select'
    canvas.isDrawingMode = !locked && !restoring && tool === 'brush'
    canvas.selection = selectable
    canvas.skipTargetFind = !selectable
    if (!selectable) {
      canvas.discardActiveObject()
    }
    canvas.getObjects().forEach((object) => {
      object.selectable = selectable
      object.evented = selectable
    })
    const cursor =
      tool === 'brush'
        ? buildAnnotationBrushCursor(strokeWidth, color)
        : tool === 'text'
          ? 'text'
          : tool === 'rect'
            ? 'crosshair'
            : 'default'
    canvas.defaultCursor = cursor
    canvas.freeDrawingCursor = cursor
    canvas.hoverCursor = selectable ? 'move' : cursor
    if (tool === 'brush') {
      const brush = new fabric.PencilBrush(canvas)
      brush.width = strokeWidth
      brush.color = color
      canvas.freeDrawingBrush = brush
    }
    canvas.upperCanvasEl.style.cursor = cursor
    canvas.requestRenderAll()
  }, [color, open, ready, strokeWidth, tool, locked, restoring])

  const setColor = useCallback(
    (nextColor: string) => {
      setColorState(nextColor)
      const canvas = fabricCanvasRef.current
      if (!canvas) return
      const objects = getFabricSelectionObjects(canvas)
      if (objects.length === 0) return
      objects.forEach((object) => {
        if (isFabricTextObject(object)) {
          object.set({ fill: nextColor })
        } else {
          object.set({ stroke: nextColor })
        }
      })
      canvas.requestRenderAll()
      commitChange()
    },
    [commitChange],
  )

  const setStrokeWidth = useCallback(
    (nextWidth: number) => {
      setStrokeWidthState(nextWidth)
      const canvas = fabricCanvasRef.current
      if (!canvas) return
      const objects = getFabricSelectionObjects(canvas).filter(
        (object) => !isFabricTextObject(object),
      )
      if (objects.length === 0) return
      objects.forEach((object) => object.set({ strokeWidth: nextWidth }))
      canvas.requestRenderAll()
      commitChange()
    },
    [commitChange],
  )

  const undo = useCallback(() => {
    const canvas = fabricCanvasRef.current
    if (lockedRef.current || restoringRef.current) return
    const previous = undoStackRef.current.pop()
    if (!canvas || previous === undefined) return
    redoStackRef.current.push(serializeAnnotationCanvas(canvas))
    void restoreSnapshot(previous)
  }, [restoreSnapshot])

  const redo = useCallback(() => {
    const canvas = fabricCanvasRef.current
    if (lockedRef.current || restoringRef.current) return
    const next = redoStackRef.current.pop()
    if (!canvas || next === undefined) return
    undoStackRef.current.push(serializeAnnotationCanvas(canvas))
    void restoreSnapshot(next)
  }, [restoreSnapshot])

  const deleteSelected = useCallback(() => {
    const canvas = fabricCanvasRef.current
    if (!canvas) return
    const objects = getFabricSelectionObjects(canvas)
    if (objects.length === 0) return
    canvas.remove(...objects)
    canvas.discardActiveObject()
    canvas.requestRenderAll()
    commitChange()
  }, [commitChange])

  const reset = useCallback(() => {
    const canvas = fabricCanvasRef.current
    if (!canvas || canvas.getObjects().length === 0) return
    canvas.clear()
    canvas.requestRenderAll()
    commitChange()
  }, [commitChange])

  const isEditingText = useCallback(() => {
    const active = fabricCanvasRef.current?.getActiveObject()
    return Boolean(
      active && isFabricTextObject(active) && Boolean((active as FabricIText).isEditing),
    )
  }, [])

  useEffect(() => {
    if (!open || locked) return
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (isEditingText() || target?.matches("input, textarea, [contenteditable='true']")) {
        return
      }
      const withMeta = event.metaKey || event.ctrlKey
      if (withMeta && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        event.stopImmediatePropagation()
        if (event.shiftKey) {
          redo()
        } else {
          undo()
        }
        return
      }
      if (
        (event.key === 'Backspace' || event.key === 'Delete') &&
        fabricCanvasRef.current?.getActiveObject()
      ) {
        event.preventDefault()
        event.stopImmediatePropagation()
        deleteSelected()
      }
    }
    window.addEventListener('keydown', handleKeyDown, { capture: true })
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true })
  }, [deleteSelected, isEditingText, open, redo, undo, locked])

  const exportOverlayCanvas = useCallback(() => {
    const canvas = fabricCanvasRef.current
    if (!canvas || canvas.getObjects().length === 0) return null
    canvas.discardActiveObject()
    canvas.renderAll()
    return canvas.toCanvasElement()
  }, [])

  return useMemo(
    () => ({
      open,
      tool,
      setTool,
      color,
      setColor,
      strokeWidth,
      setStrokeWidth,
      ready: ready && !restoring,
      error,
      hasAnnotations,
      containerRef,
      canvasRef,
      undo,
      redo,
      deleteSelected,
      reset,
      isEditingText,
      exportOverlayCanvas,
    }),
    [
      error,
      restoring,
      color,
      deleteSelected,
      exportOverlayCanvas,
      hasAnnotations,
      isEditingText,
      open,
      ready,
      redo,
      reset,
      setColor,
      setStrokeWidth,
      strokeWidth,
      tool,
      undo,
    ],
  )
}
