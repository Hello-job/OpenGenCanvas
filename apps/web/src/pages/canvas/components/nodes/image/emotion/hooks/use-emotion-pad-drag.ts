import { useEffect, useRef, useState, type PointerEvent } from 'react'
import type { CanvasEmotionPreset, EmotionPadPosition } from '../types'
import {
  emotionPadPointerPosition,
  emotionPresetPosition,
  nearestEmotionPreset,
} from '../utils/emotion-pad'

export function useEmotionPadDrag(
  preset: CanvasEmotionPreset,
  onChange: (preset: CanvasEmotionPreset) => void,
  onPreviewChange?: (position: EmotionPadPosition | null) => void,
) {
  const [pointer, setPointer] = useState<EmotionPadPosition | null>(null)
  const activePointer = useRef<number | null>(null)
  const latestPosition = useRef<EmotionPadPosition | null>(null)
  const frame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const publish = (position: EmotionPadPosition) => {
    setPointer(position)
    onPreviewChange?.(position)
    const nearest = nearestEmotionPreset(position)
    if (nearest.id !== preset.id) onChange(nearest)
  }
  const readPosition = (event: PointerEvent<HTMLDivElement>) =>
    emotionPadPointerPosition(
      event.clientX,
      event.clientY,
      event.currentTarget.getBoundingClientRect(),
    )
  const settle = (position: EmotionPadPosition) => {
    cancelAnimationFrame(frame.current)
    frame.current = 0
    activePointer.current = null
    latestPosition.current = null
    setPointer(null)
    onPreviewChange?.(null)
    onChange(nearestEmotionPreset(position))
  }
  const select = (next: CanvasEmotionPreset) => settle(emotionPresetPosition(next))
  const finish = (event: PointerEvent<HTMLDivElement>, useEventPosition: boolean) => {
    if (activePointer.current !== event.pointerId) return
    const position = useEventPosition ? readPosition(event) : latestPosition.current
    settle(position ?? emotionPresetPosition(preset))
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId)
  }

  return {
    position: pointer ?? emotionPresetPosition(preset),
    dragging: pointer !== null,
    select,
    pointerHandlers: {
      onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0 || event.isPrimary === false || activePointer.current !== null)
          return
        event.preventDefault()
        activePointer.current = event.pointerId
        event.currentTarget.setPointerCapture(event.pointerId)
        latestPosition.current = readPosition(event)
        publish(latestPosition.current)
      },
      onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
        if (activePointer.current !== event.pointerId) return
        latestPosition.current = readPosition(event)
        // 同一帧内只发布最后一个位置，避免高采样鼠标重复重绘表情预览。
        if (!frame.current)
          frame.current = requestAnimationFrame(() => {
            frame.current = 0
            if (latestPosition.current) publish(latestPosition.current)
          })
      },
      onPointerUp: (event: PointerEvent<HTMLDivElement>) => finish(event, true),
      onPointerCancel: (event: PointerEvent<HTMLDivElement>) => finish(event, false),
      onLostPointerCapture: (event: PointerEvent<HTMLDivElement>) => finish(event, false),
    },
  }
}
