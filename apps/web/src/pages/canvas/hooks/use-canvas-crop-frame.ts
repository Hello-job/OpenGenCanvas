import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import {
  ORIGINAL_IMAGE_ASPECT_RATIO,
  resolveImageToolAspectRatioValue,
  type ImageToolAspectRatio,
} from '@/pages/canvas/editor/image/crop/aspect-ratio'
import {
  fitCropFrame,
  fitRectToAspectRatio,
  resizeCropFrame,
  type CropRect,
  type CropResizeHandle,
  type CropSize,
} from '@/pages/canvas/editor/image/crop/geometry'

export type CropAspectRatio = ImageToolAspectRatio | 'free'
type Point = { x: number; y: number }
type Gesture = {
  pointerId: number
  start: Point
  frame: CropRect
  action: 'move' | 'draw' | CropResizeHandle
}

export function useCropFrame({
  bounds,
  initialScale = 1,
  defaultAspect = ORIGINAL_IMAGE_ASPECT_RATIO,
  minSize = 80,
  disabled = false,
  allowDraw = false,
  onConfirm,
  onCancel,
}: {
  bounds: CropSize
  initialScale?: number
  defaultAspect?: CropAspectRatio
  minSize?: number
  disabled?: boolean
  allowDraw?: boolean
  onConfirm?: (frame: CropRect) => void
  onCancel?: () => void
}) {
  const { width, height } = bounds
  const surface = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const [aspect, setAspectState] = useState(defaultAspect)
  const aspectRef = useRef(aspect)
  const ratio =
    aspect === 'free' ? undefined : resolveImageToolAspectRatioValue(aspect, width / height)
  const initialFrame = () => {
    const currentRatio =
      defaultAspect === 'free'
        ? width / height
        : resolveImageToolAspectRatioValue(defaultAspect, width / height)
    const size = fitCropFrame({ width, height }, currentRatio, initialScale)
    return {
      left: (width - size.width) / 2,
      top: (height - size.height) / 2,
      ...size,
    }
  }
  const [frame, setFrame] = useState<CropRect>(initialFrame)
  const minimum = Math.min(width, height, minSize)
  useEffect(() => {
    const currentRatio =
      aspectRef.current === 'free'
        ? width / height
        : resolveImageToolAspectRatioValue(aspectRef.current, width / height)
    const size = fitCropFrame({ width, height }, currentRatio, initialScale)
    gesture.current = null
    setFrame({
      left: (width - size.width) / 2,
      top: (height - size.height) / 2,
      ...size,
    })
  }, [width, height, initialScale])
  useEffect(() => {
    if (disabled && gesture.current) {
      setFrame(gesture.current.frame)
      gesture.current = null
    }
  }, [disabled])

  const cancelGesture = (event?: PointerEvent<HTMLDivElement>) => {
    if (event && gesture.current?.pointerId !== event.pointerId) return
    if (gesture.current) setFrame(gesture.current.frame)
    gesture.current = null
  }
  const setAspect = (next: CropAspectRatio) => {
    cancelGesture()
    aspectRef.current = next
    setAspectState(next)
    if (next !== 'free')
      setFrame((current) =>
        fitRectToAspectRatio(current, resolveImageToolAspectRatioValue(next, width / height)),
      )
  }
  const point = (event: PointerEvent): Point => {
    const rect = surface.current!.getBoundingClientRect()
    return {
      x: Math.max(
        0,
        Math.min(width, ((event.clientX - rect.left) / Math.max(1, rect.width)) * width),
      ),
      y: Math.max(
        0,
        Math.min(height, ((event.clientY - rect.top) / Math.max(1, rect.height)) * height),
      ),
    }
  }
  const nextFrame = (event: PointerEvent) => {
    const drag = gesture.current!
    const end = point(event),
      dx = end.x - drag.start.x,
      dy = end.y - drag.start.y
    if (drag.action === 'draw') {
      let w = Math.abs(dx),
        h = Math.abs(dy)
      if (ratio) {
        const maxWidth = dx < 0 ? drag.start.x : width - drag.start.x
        const maxHeight = dy < 0 ? drag.start.y : height - drag.start.y
        w = Math.min(Math.max(w, h * ratio), maxWidth, maxHeight * ratio)
        h = w / ratio
      }
      return {
        left: dx < 0 ? drag.start.x - w : drag.start.x,
        top: dy < 0 ? drag.start.y - h : drag.start.y,
        width: w,
        height: h,
      }
    }
    if (drag.action === 'move')
      return {
        ...drag.frame,
        left: Math.max(0, Math.min(width - drag.frame.width, drag.frame.left + dx)),
        top: Math.max(0, Math.min(height - drag.frame.height, drag.frame.top + dy)),
      }
    return resizeCropFrame({
      frame: drag.frame,
      bounds: { width, height },
      handle: drag.action,
      deltaX: dx,
      deltaY: dy,
      minSize: minimum,
      aspectRatio: ratio,
    })
  }
  const confirm = () => {
    if (!disabled && !gesture.current && frame.width >= minimum && frame.height >= minimum)
      onConfirm?.(frame)
  }
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0 || event.isPrimary === false || gesture.current) return
    const target = event.target as HTMLElement
    if (
      target.closest('[data-image-edit-toolbar],[data-crop-toolbar],[data-slot="select-content"]')
    )
      return
    const handle = target.closest<HTMLElement>('[data-crop-resize-handle]')?.dataset
      .cropResizeHandle as CropResizeHandle | undefined
    const inFrame = target.closest('[data-crop-frame]')
    if (!handle && !inFrame && !allowDraw) return
    event.preventDefault()
    event.stopPropagation()
    gesture.current = {
      pointerId: event.pointerId,
      start: point(event),
      frame,
      action: handle ?? (inFrame ? 'move' : 'draw'),
    }
    const focusTarget = handle
      ? target.closest<HTMLButtonElement>('button')
      : surface.current?.querySelector<HTMLButtonElement>('[data-crop-move]')
    focusTarget?.focus()
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!disabled && gesture.current?.pointerId === event.pointerId) setFrame(nextFrame(event))
  }
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (gesture.current?.pointerId !== event.pointerId) return
    const next = nextFrame(event),
      previous = gesture.current.frame
    gesture.current = null
    setFrame(!disabled && next.width >= minimum && next.height >= minimum ? next : previous)
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const target = event.target as HTMLElement
    if (target.closest('[data-slot="select-content"]')) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (gesture.current) cancelGesture()
      else onCancel?.()
      return
    }
    if (disabled || target.closest('[data-image-edit-toolbar],[data-crop-toolbar]')) return
    if (event.key === 'Enter' && onConfirm) {
      event.preventDefault()
      event.stopPropagation()
      confirm()
      return
    }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
    event.preventDefault()
    event.stopPropagation()
    const step = Math.max(1, Math.round(Math.min(width, height) * 0.01))
    const dx = (Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')) * step
    const dy = (Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')) * step
    let handle = target.closest<HTMLElement>('[data-crop-resize-handle]')?.dataset
      .cropResizeHandle as CropResizeHandle | undefined
    if (!handle && event.shiftKey) handle = dx ? 'mr' : 'bm'
    if (handle)
      setFrame(
        resizeCropFrame({
          frame,
          bounds: { width, height },
          handle,
          deltaX: dx,
          deltaY: dy,
          minSize: minimum,
          aspectRatio: ratio,
        }),
      )
    else
      setFrame({
        ...frame,
        left: Math.max(0, Math.min(width - frame.width, frame.left + dx)),
        top: Math.max(0, Math.min(height - frame.height, frame.top + dy)),
      })
  }
  return {
    surface,
    frame,
    aspect,
    setAspect,
    confirm,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onKeyDown,
    cancelGesture,
  }
}
export type CropFrameController = ReturnType<typeof useCropFrame>
