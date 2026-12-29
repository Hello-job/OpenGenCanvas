// Drawing engine adapted from tamen-web use-repaint-controller.ts. Canvas/Fabric objects stay
// local to the tool; pointer movement never writes React state or the canvas document.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { Canvas, FabricObject, Rect } from 'fabric'
import type * as Fabric from 'fabric'
export type RepaintTool = 'brush' | 'rect' | 'erase'
export interface RepaintController {
  tool: RepaintTool
  setTool: (tool: RepaintTool) => void
  brushSize: number
  setBrushSize: (size: number) => void
  ready: boolean
  error: string
  history: { undo: boolean; redo: boolean }
  maskRef: RefObject<HTMLCanvasElement | null>
  previewRef: RefObject<HTMLCanvasElement | null>
  undo: () => void
  redo: () => void
  clear: () => void
  exportMask: () => HTMLCanvasElement
}
export function useRepaintController(
  sourceImageUrl: string,
  ratio: number,
  locked: boolean,
): RepaintController {
  const [tool, setTool] = useState<RepaintTool>('brush')
  const [brushSize, setBrushSize] = useState(28)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [history, setHistory] = useState({ undo: false, redo: false })
  const maskRef = useRef<HTMLCanvasElement>(null)
  const previewRef = useRef<HTMLCanvasElement>(null)
  const canvasRef = useRef<Canvas | null>(null)
  const moduleRef = useRef<typeof Fabric | null>(null)
  const toolRef = useRef(tool)
  const lockedRef = useRef(locked)
  useLayoutEffect(() => {
    toolRef.current = tool
    lockedRef.current = locked
  }, [tool, locked])
  const undoStack = useRef<FabricObject[]>([]),
    redoStack = useRef<FabricObject[]>([])
  const repaint = useRef(() => {})
  const updateHistory = useCallback(
    () => setHistory({ undo: undoStack.current.length > 0, redo: redoStack.current.length > 0 }),
    [],
  )
  useEffect(() => {
    setReady(false)
    setError('')
    let disposed = false,
      canvas: Canvas | undefined,
      source: HTMLImageElement | undefined
    let removeListeners = () => {}
    let frame: number | undefined, pointerDown: PointerEvent | undefined
    let start: { x: number; y: number } | undefined, rect: Rect | undefined
    const width = Math.max(1, Math.round(640 * Math.min(1, ratio))),
      height = Math.max(1, Math.round(640 * Math.min(1, 1 / ratio)))
    const composed = document.createElement('canvas'),
      effective = document.createElement('canvas')
    composed.width = effective.width = width
    composed.height = effective.height = height
    const render = () => {
      frame = undefined
      const context = composed.getContext('2d'),
        mask = effective.getContext('2d'),
        preview = previewRef.current?.getContext('2d')
      if (!canvas || !source?.naturalWidth || !context || !mask || !preview) return
      context.clearRect(0, 0, width, height)
      context.drawImage(source, 0, 0, width, height)
      mask.clearRect(0, 0, width, height)
      mask.globalCompositeOperation = 'source-over'
      mask.drawImage(canvas.lowerCanvasEl, 0, 0, width, height)
      mask.globalCompositeOperation =
        toolRef.current === 'erase' ? 'destination-out' : 'source-over'
      mask.drawImage(canvas.upperCanvasEl, 0, 0, width, height)
      // A stationary press has no path on Fabric's preview layer until the first move.
      if (start && !rect && canvas.freeDrawingBrush) {
        mask.beginPath()
        mask.arc(start.x, start.y, canvas.freeDrawingBrush.width / 2, 0, Math.PI * 2)
        mask.fill()
      }
      context.save()
      context.globalAlpha = 0.7
      context.globalCompositeOperation = 'destination-out'
      context.drawImage(effective, 0, 0)
      context.restore()
      preview.clearRect(0, 0, width, height)
      preview.drawImage(composed, 0, 0)
    }
    const schedule = () => {
      if (frame === undefined) frame = requestAnimationFrame(render)
    }
    const committed = () => {
      canvas?.renderAll()
      schedule()
    }
    repaint.current = committed
    const record = (object: FabricObject) => {
      undoStack.current.push(object)
      if (undoStack.current.length > 200) undoStack.current.shift()
      redoStack.current = []
      updateHistory()
    }
    void import('fabric')
      .then(async (fabric) => {
        if (disposed || !maskRef.current || !previewRef.current) return
        moduleRef.current = fabric
        canvas = new fabric.Canvas(maskRef.current, {
          width,
          height,
          enableRetinaScaling: false,
          selection: false,
          skipTargetFind: true,
          enablePointerEvents: true,
          allowTouchScrolling: false,
        })
        canvasRef.current = canvas
        Object.assign(canvas.wrapperEl.style, {
          position: 'absolute',
          inset: '0',
          width: '100%',
          height: '100%',
          opacity: '0',
        })
        for (const element of [canvas.lowerCanvasEl, canvas.upperCanvasEl])
          Object.assign(element.style, { width: '100%', height: '100%', touchAction: 'none' })
        canvas.upperCanvasEl.setAttribute('aria-label', '重绘蒙版绘图区')
        canvas.upperCanvasEl.tabIndex = 0
        previewRef.current.width = width
        previewRef.current.height = height
        source = new Image()
        source.decoding = 'async'
        source.src = sourceImageUrl
        await source.decode()
        if (disposed) return
        canvas.on('before:path:created', ({ path }) =>
          path.set({
            selectable: false,
            evented: false,
            fill: null,
            stroke: '#fff',
            objectCaching: false,
            globalCompositeOperation:
              toolRef.current === 'erase' ? 'destination-out' : 'source-over',
          }),
        )
        canvas.on('path:created', ({ path }) => {
          if (lockedRef.current) canvas?.remove(path)
          else record(path)
          committed()
        })
        canvas.on('mouse:down', ({ e }) => {
          if (!canvas || lockedRef.current || !('pointerId' in e) || !e.isPrimary || e.button !== 0)
            return
          pointerDown = e
          start = canvas.getScenePoint(e)
          if (toolRef.current !== 'rect') {
            schedule()
            return
          }
          rect = new fabric.Rect({
            originX: 'left',
            originY: 'top',
            left: start.x,
            top: start.y,
            width: 1,
            height: 1,
            fill: 'rgba(255,255,255,.24)',
            stroke: '#fff',
            strokeWidth: 1.5,
            strokeDashArray: [6, 4],
            selectable: false,
            evented: false,
            objectCaching: false,
          })
          canvas.add(rect)
          schedule()
        })
        // Fabric listens for pointerup on the document, but not for interrupted gestures.
        const finishStroke = () => {
          if (!pointerDown) return
          const { pointerId, pointerType, clientX, clientY } = pointerDown
          document.dispatchEvent(
            new PointerEvent('pointerup', {
              pointerId,
              pointerType,
              isPrimary: true,
              clientX,
              clientY,
            }),
          )
        }
        const cancelPointer = (event: PointerEvent) => {
          if (pointerDown?.pointerId === event.pointerId) finishStroke()
        }
        document.addEventListener('pointercancel', cancelPointer)
        window.addEventListener('blur', finishStroke)
        canvas.on('mouse:move:before', ({ e }) => {
          if ('pointerId' in e && pointerDown?.pointerId === e.pointerId && !(e.buttons & 1))
            finishStroke()
        })
        canvas.on('mouse:move', ({ e }) => {
          if (!pointerDown || lockedRef.current) return
          if (!rect) start = undefined
          if (canvas && rect && start) {
            const p = canvas.getScenePoint(e)
            rect.set({
              left: Math.min(start.x, p.x),
              top: Math.min(start.y, p.y),
              width: Math.abs(p.x - start.x),
              height: Math.abs(p.y - start.y),
            })
            rect.setCoords()
            canvas.requestRenderAll()
          }
          schedule()
        })
        canvas.on('mouse:up', ({ e }) => {
          if (!('pointerId' in e) || pointerDown?.pointerId !== e.pointerId) return
          pointerDown = undefined
          start = undefined
          if (!canvas || !rect) return
          if (lockedRef.current || rect.width < 2 || rect.height < 2) canvas.remove(rect)
          else {
            rect.set({ fill: '#fff', stroke: null, strokeWidth: 0, strokeDashArray: null })
            record(rect)
          }
          rect = undefined
          committed()
        })
        const keyboardPoint = { x: width / 2, y: height / 2 }
        const drawByKeyboard = (event: KeyboardEvent) => {
          if (lockedRef.current || !canvas) return
          if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
            event.preventDefault()
            const step = event.shiftKey ? 30 : 10
            keyboardPoint.x = Math.max(
              0,
              Math.min(
                width,
                keyboardPoint.x +
                  (event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0),
              ),
            )
            keyboardPoint.y = Math.max(
              0,
              Math.min(
                height,
                keyboardPoint.y +
                  (event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0),
              ),
            )
          } else if (event.key === ' ' || event.key === 'Enter') {
            event.preventDefault()
            const size = canvas.freeDrawingBrush?.width ?? 28
            const object =
              toolRef.current === 'rect'
                ? new fabric.Rect({
                    left: keyboardPoint.x,
                    top: keyboardPoint.y,
                    width: size * 2,
                    height: size * 2,
                    originX: 'center',
                    originY: 'center',
                    fill: '#fff',
                    selectable: false,
                    evented: false,
                    objectCaching: false,
                  })
                : new fabric.Circle({
                    left: keyboardPoint.x,
                    top: keyboardPoint.y,
                    radius: size / 2,
                    originX: 'center',
                    originY: 'center',
                    fill: '#fff',
                    selectable: false,
                    evented: false,
                    objectCaching: false,
                    globalCompositeOperation:
                      toolRef.current === 'erase' ? 'destination-out' : 'source-over',
                  })
            canvas.add(object)
            record(object)
            committed()
          }
        }
        canvas.upperCanvasEl.setAttribute('aria-label', '重绘蒙版绘图区（方向键移动，空格涂抹）')
        canvas.upperCanvasEl.addEventListener('keydown', drawByKeyboard)
        removeListeners = () => {
          document.removeEventListener('pointercancel', cancelPointer)
          window.removeEventListener('blur', finishStroke)
          canvas?.upperCanvasEl.removeEventListener('keydown', drawByKeyboard)
        }
        render()
        setReady(true)
      })
      .catch(() => {
        if (!disposed) setError('重绘画布加载失败，请关闭后重试')
      })
    return () => {
      disposed = true
      removeListeners()
      if (frame !== undefined) cancelAnimationFrame(frame)
      repaint.current = () => {}
      if (canvas) void canvas.dispose()
      if (canvasRef.current === canvas) canvasRef.current = null
      moduleRef.current = null
      undoStack.current = []
      redoStack.current = []
    }
  }, [sourceImageUrl, ratio, updateHistory])
  useEffect(() => {
    const canvas = canvasRef.current,
      fabric = moduleRef.current
    if (!canvas || !fabric || !ready) return
    canvas.isDrawingMode = !locked && tool !== 'rect'
    canvas.upperCanvasEl.style.pointerEvents = locked ? 'none' : 'auto'
    canvas.defaultCursor = tool === 'rect' ? 'crosshair' : 'none'
    if (tool !== 'rect') {
      const brush = new fabric.PencilBrush(canvas)
      brush.width = brushSize
      brush.color = '#fff'
      canvas.freeDrawingBrush = brush
      const size = Math.max(
        8,
        Math.min(
          80,
          (brushSize * canvas.upperCanvasEl.getBoundingClientRect().width) / canvas.getWidth(),
        ),
      )
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${Math.max(1, size / 2 - 1.5)}" fill="none" stroke="white" stroke-width="1.5"/></svg>`
      canvas.freeDrawingCursor = `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${size / 2} ${size / 2}, crosshair`
    }
    repaint.current()
  }, [ready, tool, brushSize, locked])
  const undo = () => {
    if (locked) return
    const object = undoStack.current.pop()
    if (object) {
      canvasRef.current?.remove(object)
      redoStack.current.push(object)
      updateHistory()
      repaint.current()
    }
  }
  const redo = () => {
    if (locked) return
    const object = redoStack.current.pop()
    if (object) {
      canvasRef.current?.add(object)
      undoStack.current.push(object)
      updateHistory()
      repaint.current()
    }
  }
  const clear = () => {
    if (locked) return
    canvasRef.current?.clear()
    undoStack.current = []
    redoStack.current = []
    updateHistory()
    repaint.current()
  }
  const exportMask = () => {
    const canvas = canvasRef.current
    if (!ready || !canvas) throw new Error('重绘画布尚未准备好')
    canvas.renderAll()
    const mask = canvas.toCanvasElement(),
      context = mask.getContext('2d')
    if (!context) throw new Error('蒙版导出失败')
    const pixels = context.getImageData(0, 0, mask.width, mask.height).data
    let marked = false,
      retained = false
    for (let i = 3; i < pixels.length; i += 4) {
      marked ||= pixels[i] > 0
      retained ||= pixels[i] < 255
      if (marked && retained) break
    }
    if (!marked) throw new Error('请先涂抹需要重绘的区域')
    if (!retained) throw new Error('请保留部分原图区域')
    return mask
  }
  return {
    tool,
    setTool,
    brushSize,
    setBrushSize,
    ready,
    error,
    history,
    maskRef,
    previewRef,
    undo,
    redo,
    clear,
    exportMask,
  }
}
