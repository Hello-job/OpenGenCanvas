import React, { useCallback, useEffect, useRef, useState } from 'react'
import { clampValue } from '../document/geometry'
import { useImageEditorViewport } from './use-viewport-size'
import type { EditorDocument } from '../document/use-editor-document'

export const HANDLE_PADDING = 24
export function useStageViewport(doc: EditorDocument, enabled: boolean) {
  const { canvasSize, setCanvasSize, setAspect, pendingFitToViewportRef } = doc
  const { snapshot } = doc.history

  const canvasContainerRef = useRef<HTMLDivElement | null>(null)

  const [wrapper, setWrapper] = useState<HTMLDivElement | null>(null)

  const viewportSize = useImageEditorViewport()

  const [viewScale, setViewScale] = useState(1)

  const [viewOffset, setViewOffset] = useState({ x: 0, y: 0 })

  const viewScaleRef = useRef(1)

  const viewOffsetRef = useRef({ x: 0, y: 0 })

  const [isCanvasResizing, setIsCanvasResizing] = useState(false)

  const [resizePreview, setResizePreview] = useState<{
    width: number
    height: number
  } | null>(null)

  const { width: displayWidth, height: displayHeight } = resizePreview ?? canvasSize

  const [resizePreviewOffset, setResizePreviewOffset] = useState<{
    x: number
    y: number
  } | null>(null)

  const [autoFitEnabled, setAutoFitEnabled] = useState(true)

  const [isPanning, setIsPanning] = useState(false)

  const fitRequestRef = useRef<number | null>(null)

  const fitToViewportRef = useRef<(animate: boolean, force?: boolean) => void>(() => {})

  const [fitAnimating, setFitAnimating] = useState(false)

  const fitTimerRef = useRef<number | null>(null)

  const dragRef = useRef<
    | {
        mode: 'resize'
        handle: 'top' | 'bottom' | 'left' | 'right'
        start: { x: number; y: number }
        startSize: typeof canvasSize
      }
    | {
        mode: 'pan'
        start: { x: number; y: number }
        startOffset: { x: number; y: number }
      }
    | null
  >(null)

  const fitToViewport = useCallback(
    (animate: boolean, force = false) => {
      if (!viewportSize.width || !viewportSize.height) return
      if (!autoFitEnabled && !force) return
      const scale = clampValue(
        Math.min(
          (viewportSize.width * 0.6) / canvasSize.width,
          (viewportSize.height * 0.6) / canvasSize.height,
        ),
        0.1,
        5,
      )
      const offsetX = (viewportSize.width - canvasSize.width * scale) / 2 - HANDLE_PADDING * scale
      const offsetY = (viewportSize.height - canvasSize.height * scale) / 2 - HANDLE_PADDING * scale
      setViewScale(scale)
      setViewOffset({ x: offsetX, y: offsetY })
      if (animate) {
        setFitAnimating(true)
        if (fitTimerRef.current) window.clearTimeout(fitTimerRef.current)
        fitTimerRef.current = window.setTimeout(() => setFitAnimating(false), 320)
      }
    },
    [autoFitEnabled, canvasSize.height, canvasSize.width, viewportSize.height, viewportSize.width],
  )

  useEffect(() => {
    fitToViewportRef.current = fitToViewport
  }, [fitToViewport])

  const scheduleFitToViewport = useCallback((animate: boolean, force = false) => {
    if (fitRequestRef.current) window.cancelAnimationFrame(fitRequestRef.current)
    fitRequestRef.current = window.requestAnimationFrame(() => {
      fitRequestRef.current = null
      fitToViewportRef.current(animate, force)
    })
  }, [])

  useEffect(() => {
    if (pendingFitToViewportRef.current) {
      pendingFitToViewportRef.current = false
      scheduleFitToViewport(true, true)
    }
  }, [canvasSize, pendingFitToViewportRef, scheduleFitToViewport])

  useEffect(() => {
    if (!enabled) return
    if (!viewportSize.width || !viewportSize.height) return
    if (dragRef.current?.mode === 'resize') return
    fitToViewportRef.current(false)
  }, [enabled, viewportSize.width, viewportSize.height])

  const getPointerFromEvent = (event: React.PointerEvent<HTMLElement>) => {
    const canvas = canvasContainerRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    const scaleX = canvasSize.width / rect.width
    const scaleY = canvasSize.height / rect.height
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    }
  }

  const handleResizeStart = (
    handle: 'top' | 'bottom' | 'left' | 'right',
    event: React.PointerEvent,
  ) => {
    event.stopPropagation()
    dragRef.current = {
      mode: 'resize',
      start: { x: event.clientX, y: event.clientY },
      handle,
      startSize: { ...canvasSize },
    }
    setIsCanvasResizing(true)
    setResizePreview({ ...canvasSize })
    setResizePreviewOffset({ x: 0, y: 0 })
    if (wrapper) {
      try {
        wrapper.setPointerCapture(event.pointerId)
      } catch {
        // 忽略无法捕获指针的情况
      }
    }
  }

  const handleResizeMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return
    if (dragRef.current.mode === 'resize') {
      const scale = Math.max(0.1, viewScale)
      const start = dragRef.current.start
      const startSize = dragRef.current.startSize
      const dx = Math.round((event.clientX - start.x) / scale)
      const dy = Math.round((event.clientY - start.y) / scale)

      const next = { ...startSize }
      if (dragRef.current?.handle === 'left')
        next.width = clampValue(startSize.width - dx, 250, 9999)
      if (dragRef.current?.handle === 'right')
        next.width = clampValue(startSize.width + dx, 250, 9999)
      if (dragRef.current?.handle === 'top')
        next.height = clampValue(startSize.height - dy, 250, 9999)
      if (dragRef.current?.handle === 'bottom')
        next.height = clampValue(startSize.height + dy, 250, 9999)
      setResizePreview(next)
      const offsetX = dragRef.current?.handle === 'left' ? startSize.width - next.width : 0
      const offsetY = dragRef.current?.handle === 'top' ? startSize.height - next.height : 0
      setResizePreviewOffset({ x: offsetX, y: offsetY })
      return
    }
    if (dragRef.current.mode === 'pan') {
      const dx = event.clientX - dragRef.current.start.x
      const dy = event.clientY - dragRef.current.start.y
      const base = dragRef.current.startOffset
      setViewOffset({ x: base.x + dx, y: base.y + dy })
      return
    }
  }

  const handleWrapperPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const target = event.target as HTMLElement
    if (!event.currentTarget.contains(target) || target.closest('[data-pan-ignore="true"]')) return
    if (target.closest('[data-canvas-area="true"]')) return
    setAutoFitEnabled(false)
    setIsPanning(true)
    dragRef.current = {
      mode: 'pan',
      start: { x: event.clientX, y: event.clientY },
      startOffset: { ...viewOffset },
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handleResizeEnd = () => {
    if (!dragRef.current) return
    const mode = dragRef.current.mode
    if (mode !== 'resize' && mode !== 'pan') return
    const preview = resizePreview
    dragRef.current = null
    setIsCanvasResizing(false)
    if (mode === 'pan') {
      setIsPanning(false)
    }
    if (mode === 'resize') {
      setResizePreviewOffset(null)
      if (preview && (preview.width !== canvasSize.width || preview.height !== canvasSize.height)) {
        snapshot()
        setAspect('custom')
        setCanvasSize(preview)
        setResizePreview(null)
        pendingFitToViewportRef.current = true
      } else {
        setResizePreview(null)
        scheduleFitToViewport(true, true)
      }
    }
  }

  useEffect(() => {
    viewScaleRef.current = viewScale
    viewOffsetRef.current = viewOffset
  }, [viewScale, viewOffset])

  useEffect(() => {
    if (!enabled || !wrapper) return
    const onWheel = (event: WheelEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-pan-ignore]')) return
      event.preventDefault()
      setAutoFitEnabled(false)
      const zoomFactor = event.deltaY < 0 ? 1.08 : 0.92
      const currentScale = viewScaleRef.current
      const currentOffset = viewOffsetRef.current
      const nextScale = clampValue(currentScale * zoomFactor, 0.1, 5)
      const rect = wrapper.getBoundingClientRect()
      const px = event.clientX - rect.left
      const py = event.clientY - rect.top
      const wx = (px - currentOffset.x) / currentScale
      const wy = (py - currentOffset.y) / currentScale
      setViewScale(nextScale)
      setViewOffset({ x: px - wx * nextScale, y: py - wy * nextScale })
    }
    wrapper.addEventListener('wheel', onWheel, { passive: false })
    return () => wrapper.removeEventListener('wheel', onWheel)
  }, [enabled, wrapper])

  useEffect(
    () => () => {
      if (fitRequestRef.current !== null) window.cancelAnimationFrame(fitRequestRef.current)
      if (fitTimerRef.current !== null) window.clearTimeout(fitTimerRef.current)
    },
    [],
  )
  return {
    canvasContainerRef,
    setWrapper,
    displayWidth,
    displayHeight,
    viewportSize,
    viewScale,
    viewOffset,
    fitAnimating,
    isCanvasResizing,
    effectiveOffset: resizePreviewOffset ?? { x: 0, y: 0 },
    panCursor: isPanning ? 'grabbing' : 'grab',
    setAutoFitEnabled,
    scheduleFitToViewport,
    getPointerFromEvent,
    handleWrapperPointerDown,
    handleResizeStart,
    handleResizeMove,
    handleResizeEnd,
  }
}
export type StageViewport = ReturnType<typeof useStageViewport>
