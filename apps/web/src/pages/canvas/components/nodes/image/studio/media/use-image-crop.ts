import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { clampValue, rotatePoint, resolveImageCrop } from '../document/geometry'
import type { ImageElement, ToolType } from '../document/types'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
import type { EditorDocument } from '../document/use-editor-document'
import type { StageViewport } from '../stage/use-stage-viewport'
import type { EditorImages } from './use-editor-images'
import type { LayerCommands } from '../layers/use-layer-commands'

export function useImageCrop(
  doc: EditorDocument,
  activeTool: ToolType,
  getPointerFromEvent: StageViewport['getPointerFromEvent'],
  loadImage: EditorImages['loadImage'],
  updateImageById: LayerCommands['updateImageById'],
) {
  const toast = useNotifications()
  const { t } = useI18n()
  const { elements, selectedId } = doc
  const { snapshot } = doc.history

  const [imageCrop, setImageCrop] = useState<{
    id: string
    rect: { x: number; y: number; width: number; height: number }
  } | null>(null)

  const cropDragRef = useRef<{
    mode: 'move' | 'resize'
    handle?: 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'
    start: { x: number; y: number }
    startRect: { x: number; y: number; width: number; height: number }
  } | null>(null)

  const handleImageCropStart = (
    event: React.PointerEvent<HTMLDivElement>,
    mode: 'move' | 'resize',
    handle?: 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se',
  ) => {
    if (!imageCrop) return
    event.stopPropagation()
    cropDragRef.current = {
      mode,
      handle,
      start: getPointerFromEvent(event),
      startRect: { ...imageCrop.rect },
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  const handleImageCropMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!imageCrop || !cropDragRef.current) return
    const drag = cropDragRef.current
    const point = getPointerFromEvent(event)
    const selected = elements.find((el) => el.id === imageCrop.id) as ImageElement | undefined
    if (!selected) return
    const { x: dx, y: dy } = rotatePoint(
      { x: point.x - drag.start.x, y: point.y - drag.start.y },
      { x: 0, y: 0 },
      (-(selected.rotation ?? 0) * Math.PI) / 180,
    )
    const bounds = {
      x: selected.x,
      y: selected.y,
      width: selected.width,
      height: selected.height,
    }
    const next = { ...drag.startRect }
    if (drag.mode === 'move') {
      next.x = clampValue(
        drag.startRect.x + dx,
        bounds.x,
        bounds.x + bounds.width - drag.startRect.width,
      )
      next.y = clampValue(
        drag.startRect.y + dy,
        bounds.y,
        bounds.y + bounds.height - drag.startRect.height,
      )
    } else if (drag.handle) {
      const minSize = 20
      if (drag.handle.includes('w')) {
        next.x = clampValue(
          drag.startRect.x + dx,
          bounds.x,
          drag.startRect.x + drag.startRect.width - minSize,
        )
        next.width = drag.startRect.width - (next.x - drag.startRect.x)
      }
      if (drag.handle.includes('e')) {
        next.width = clampValue(
          drag.startRect.width + dx,
          minSize,
          bounds.x + bounds.width - drag.startRect.x,
        )
      }
      if (drag.handle.includes('n')) {
        next.y = clampValue(
          drag.startRect.y + dy,
          bounds.y,
          drag.startRect.y + drag.startRect.height - minSize,
        )
        next.height = drag.startRect.height - (next.y - drag.startRect.y)
      }
      if (drag.handle.includes('s')) {
        next.height = clampValue(
          drag.startRect.height + dy,
          minSize,
          bounds.y + bounds.height - drag.startRect.y,
        )
      }
      if (next.x < bounds.x) {
        next.width -= bounds.x - next.x
        next.x = bounds.x
      }
      if (next.y < bounds.y) {
        next.height -= bounds.y - next.y
        next.y = bounds.y
      }
      if (next.x + next.width > bounds.x + bounds.width) {
        next.width = bounds.x + bounds.width - next.x
      }
      if (next.y + next.height > bounds.y + bounds.height) {
        next.height = bounds.y + bounds.height - next.y
      }
    }
    setImageCrop((prev) => (prev ? { ...prev, rect: next } : prev))
  }

  const handleImageCropEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!cropDragRef.current) return
    cropDragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const startImageCrop = useCallback(() => {
    if (!selectedId) return
    const target = elements.find((el) => el.id === selectedId)
    if (!target || target.type !== 'image') return
    setImageCrop({
      id: target.id,
      rect: {
        x: target.x,
        y: target.y,
        width: target.width,
        height: target.height,
      },
    })
  }, [elements, selectedId])

  const cancelImageCrop = useCallback(() => {
    setImageCrop(null)
  }, [])

  const confirmImageCrop = useCallback(async () => {
    if (!imageCrop) return
    const target = elements.find((el) => el.id === imageCrop.id) as ImageElement | undefined
    if (!target) return
    try {
      const rect = imageCrop.rect
      if (
        rect.x === target.x &&
        rect.y === target.y &&
        rect.width === target.width &&
        rect.height === target.height
      ) {
        setImageCrop(null)
        return
      }
      const img = await loadImage(target.url)
      const crop = resolveImageCrop(target, rect, {
        width: img.naturalWidth,
        height: img.naturalHeight,
      })
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(crop.sourceWidth))
      canvas.height = Math.max(1, Math.round(crop.sourceHeight))
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error(t('canvas.imageEditor.cropError'))
      ctx.drawImage(
        img,
        crop.sourceX,
        crop.sourceY,
        crop.sourceWidth,
        crop.sourceHeight,
        0,
        0,
        canvas.width,
        canvas.height,
      )
      const url = canvas.toDataURL('image/png')
      snapshot()
      updateImageById(target.id, { url, ...crop.placement })
      setImageCrop(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('canvas.imageEditor.cropError'))
    }
  }, [elements, imageCrop, loadImage, snapshot, t, toast, updateImageById])

  useEffect(() => {
    if (imageCrop && (activeTool !== 'selection' || selectedId !== imageCrop.id)) setImageCrop(null)
  }, [activeTool, selectedId, imageCrop])
  return {
    imageCrop,
    startImageCrop,
    cancelImageCrop,
    confirmImageCrop,
    handleImageCropStart,
    handleImageCropMove,
    handleImageCropEnd,
  }
}
