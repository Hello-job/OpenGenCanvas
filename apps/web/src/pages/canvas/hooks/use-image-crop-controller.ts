import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { useStore } from '@xyflow/react'
import { useShallow } from 'zustand/react/shallow'
import {
  IMAGE_TOOL_ASPECT_RATIO_OPTIONS,
  ORIGINAL_IMAGE_ASPECT_RATIO,
  resolveImageToolAspectRatioValue,
  type ImageToolAspectRatio,
} from '@/pages/canvas/editor/image/crop/aspect-ratio'
import {
  fitCropFrame,
  fitRectToAspectRatio,
  resizeCropFrame,
  type CropResizeHandle,
} from '@/pages/canvas/editor/image/crop/geometry'

export type { CropResizeHandle } from '@/pages/canvas/editor/image/crop/geometry'

interface UseCropControllerProps {
  open: boolean
  sourceImageUrl: string
  ratio: number
  cardRef: RefObject<HTMLDivElement | null>
}

export const useCropController = ({
  open,
  sourceImageUrl,
  ratio,
  cardRef,
}: UseCropControllerProps) => {
  const viewport = useStore(useShallow((s) => s.transform))
  const previousRect = useRef<{ width: number; height: number } | null>(null)
  const previousAspect = useRef<number | null>(null)
  const [aspect, setAspect] = useState<ImageToolAspectRatio>(ORIGINAL_IMAGE_ASPECT_RATIO)
  const [sourceRatio, setSourceRatio] = useState(ratio > 0 ? ratio : 1)
  const [imageRect, setImageRect] = useState<{
    left: number
    top: number
    width: number
    height: number
  } | null>(null)
  const [frameCenter, setFrameCenter] = useState({ x: 0, y: 0 })
  const [frameSize, setFrameSize] = useState({ width: 240, height: 240 })
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [overlayVisible, setOverlayVisible] = useState(false)

  const dragRef = useRef<{
    startX: number
    startY: number
    startOffsetX: number
    startOffsetY: number
  } | null>(null)
  const resizeRef = useRef<{
    startX: number
    startY: number
    startFrame: {
      left: number
      top: number
      width: number
      height: number
    }
    handle: CropResizeHandle
  } | null>(null)
  const pointerCleanupRef = useRef<(() => void) | null>(null)

  useEffect(
    () => () => {
      pointerCleanupRef.current?.()
    },
    [],
  )

  const aspectRatio = useMemo(() => {
    return resolveImageToolAspectRatioValue(aspect, sourceRatio)
  }, [aspect, sourceRatio])

  useLayoutEffect(() => {
    if (!open) return
    const card = cardRef.current
    if (!card) return
    const media = card.querySelector<HTMLElement>("[data-canvas-selection-body='primary']") ?? card
    const updateImageRect = () => {
      const rect = media.getBoundingClientRect()
      const measuredRatio =
        media instanceof HTMLImageElement && media.naturalWidth > 0 && media.naturalHeight > 0
          ? media.naturalWidth / media.naturalHeight
          : ratio
      const nextImageRect = fitRectToAspectRatio(
        {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
        },
        measuredRatio,
      )
      setSourceRatio(measuredRatio)
      setImageRect(nextImageRect)
      setFrameCenter({
        x: nextImageRect.left + nextImageRect.width / 2,
        y: nextImageRect.top + nextImageRect.height / 2,
      })
    }

    updateImageRect()
    const resizeObserver = new ResizeObserver(updateImageRect)
    resizeObserver.observe(media)
    media.addEventListener('load', updateImageRect)
    window.addEventListener('resize', updateImageRect)
    window.addEventListener('scroll', updateImageRect, true)
    return () => {
      resizeObserver.disconnect()
      media.removeEventListener('load', updateImageRect)
      window.removeEventListener('resize', updateImageRect)
      window.removeEventListener('scroll', updateImageRect, true)
    }
  }, [cardRef, open, ratio, viewport])

  useEffect(() => {
    if (!open || !imageRect) return
    const previous = previousRect.current
    if (previous && previousAspect.current === aspectRatio) {
      const sx = imageRect.width / previous.width,
        sy = imageRect.height / previous.height
      setFrameSize((size) => ({ width: size.width * sx, height: size.height * sy }))
      setOffset((point) => ({ x: point.x * sx, y: point.y * sy }))
    } else {
      setFrameSize(fitCropFrame(imageRect, aspectRatio))
      setOffset({ x: 0, y: 0 })
    }
    previousRect.current = imageRect
    previousAspect.current = aspectRatio
  }, [aspectRatio, imageRect, open])

  useLayoutEffect(() => {
    if (!open) return
    setOverlayVisible(false)
    const raf = window.requestAnimationFrame(() => setOverlayVisible(true))

    return () => {
      window.cancelAnimationFrame(raf)

      setOverlayVisible(false)
    }
  }, [open])

  const handleResizeStart = useCallback(
    (handle: CropResizeHandle) => (event: React.PointerEvent) => {
      event.preventDefault()
      event.stopPropagation()
      pointerCleanupRef.current?.()
      const imageW = imageRect?.width ?? frameSize.width
      const imageH = imageRect?.height ?? frameSize.height
      resizeRef.current = {
        startX: event.clientX,
        startY: event.clientY,
        startFrame: {
          left: (imageW - frameSize.width) / 2 + offset.x,
          top: (imageH - frameSize.height) / 2 + offset.y,
          width: frameSize.width,
          height: frameSize.height,
        },
        handle,
      }
      const onMove = (moveEvent: PointerEvent) => {
        if (!resizeRef.current) return
        const { startX, startY, startFrame } = resizeRef.current
        const dx = moveEvent.clientX - startX
        const dy = moveEvent.clientY - startY
        const nextFrame = resizeCropFrame({
          frame: startFrame,
          bounds: { width: imageW, height: imageH },
          handle,
          deltaX: dx,
          deltaY: dy,
        })

        setFrameSize({ width: nextFrame.width, height: nextFrame.height })
        setOffset({
          x: nextFrame.left + nextFrame.width / 2 - imageW / 2,
          y: nextFrame.top + nextFrame.height / 2 - imageH / 2,
        })
      }
      const cleanup = () => {
        resizeRef.current = null
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', cleanup)
        window.removeEventListener('pointercancel', cleanup)
        if (pointerCleanupRef.current === cleanup) {
          pointerCleanupRef.current = null
        }
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', cleanup)
      window.addEventListener('pointercancel', cleanup)
      pointerCleanupRef.current = cleanup
    },
    [frameSize.height, frameSize.width, imageRect, offset.x, offset.y],
  )

  const handleDragStart = useCallback(
    (event: React.PointerEvent) => {
      event.preventDefault()
      event.stopPropagation()
      pointerCleanupRef.current?.()
      dragRef.current = {
        startX: event.clientX,
        startY: event.clientY,
        startOffsetX: offset.x,
        startOffsetY: offset.y,
      }
      const handleMove = (moveEvent: PointerEvent) => {
        if (!dragRef.current) return
        const dx = moveEvent.clientX - dragRef.current.startX
        const dy = moveEvent.clientY - dragRef.current.startY

        const frameW = frameSize.width
        const frameH = frameSize.height
        const imageWidth = imageRect?.width ?? frameW
        const imageHeight = imageRect?.height ?? frameH
        const maxX = Math.max(0, (imageWidth - frameW) / 2)
        const maxY = Math.max(0, (imageHeight - frameH) / 2)
        const nextX = Math.max(-maxX, Math.min(maxX, dragRef.current.startOffsetX + dx))
        const nextY = Math.max(-maxY, Math.min(maxY, dragRef.current.startOffsetY + dy))
        setOffset({ x: nextX, y: nextY })
      }
      const cleanup = () => {
        dragRef.current = null
        window.removeEventListener('pointermove', handleMove)
        window.removeEventListener('pointerup', cleanup)
        window.removeEventListener('pointercancel', cleanup)
        if (pointerCleanupRef.current === cleanup) {
          pointerCleanupRef.current = null
        }
      }
      window.addEventListener('pointermove', handleMove)
      window.addEventListener('pointerup', cleanup)
      window.addEventListener('pointercancel', cleanup)
      pointerCleanupRef.current = cleanup
    },
    [frameSize.height, frameSize.width, imageRect, offset.x, offset.y],
  )

  const handleKeyboard = (event: React.KeyboardEvent, handle?: CropResizeHandle) => {
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      event.key
    ]
    if (!delta || !imageRect) return
    event.preventDefault()
    event.stopPropagation()
    const step = event.shiftKey ? 10 : 1
    if (handle) {
      const next = resizeCropFrame({
        frame: {
          left: (imageRect.width - frameSize.width) / 2 + offset.x,
          top: (imageRect.height - frameSize.height) / 2 + offset.y,
          ...frameSize,
        },
        bounds: imageRect,
        handle,
        deltaX: delta[0] * step,
        deltaY: delta[1] * step,
      })
      setFrameSize({ width: next.width, height: next.height })
      setOffset({
        x: next.left + next.width / 2 - imageRect.width / 2,
        y: next.top + next.height / 2 - imageRect.height / 2,
      })
    } else {
      const maxX = (imageRect.width - frameSize.width) / 2
      const maxY = (imageRect.height - frameSize.height) / 2
      setOffset({
        x: Math.max(-maxX, Math.min(maxX, offset.x + delta[0] * step)),
        y: Math.max(-maxY, Math.min(maxY, offset.y + delta[1] * step)),
      })
    }
  }

  const exportCroppedBlob = useCallback(async () => {
    if (!sourceImageUrl || !imageRect) return null
    const response = await sessionFetch(sourceImageUrl)
    if (!response.ok) {
      throw new Error('裁切图片加载失败')
    }
    const blob = await response.blob()
    const blobUrl = URL.createObjectURL(blob)
    try {
      const img = new Image()
      img.src = blobUrl
      await img.decode()

      const scaleX = img.naturalWidth / imageRect.width
      const scaleY = img.naturalHeight / imageRect.height
      const rectLeft = frameCenter.x + offset.x - frameSize.width / 2 - imageRect.left
      const rectTop = frameCenter.y + offset.y - frameSize.height / 2 - imageRect.top
      const srcX = Math.max(0, rectLeft * scaleX)
      const srcY = Math.max(0, rectTop * scaleY)
      const srcW = Math.min(img.naturalWidth - srcX, frameSize.width * scaleX)
      const srcH = Math.min(img.naturalHeight - srcY, frameSize.height * scaleY)

      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(srcW))
      canvas.height = Math.max(1, Math.round(srcH))
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        throw new Error('裁切失败')
      }
      ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, canvas.width, canvas.height)

      return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    } finally {
      URL.revokeObjectURL(blobUrl)
    }
  }, [
    frameCenter.x,
    frameCenter.y,
    frameSize.height,
    frameSize.width,
    imageRect,
    offset.x,
    offset.y,
    sourceImageUrl,
  ])

  return {
    aspect,
    setAspect,
    aspectRatio,
    aspectOptions: IMAGE_TOOL_ASPECT_RATIO_OPTIONS,
    imageRect,
    frameCenter,
    frameSize,
    offset,
    overlayVisible,
    handleResizeStart,
    handleDragStart,
    exportCroppedBlob,
    handleKeyboard,
  }
}

export type CropController = ReturnType<typeof useCropController>
