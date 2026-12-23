import type { CanvasEmotionPreset, EmotionPadPosition } from '../types'
import { canvasEmotionPresets } from './presets'

function clampCoordinate(value: number) {
  return Math.max(0, Math.min(4, value))
}

export function emotionPresetPosition(preset: CanvasEmotionPreset): EmotionPadPosition {
  return { x: 2 - preset.intimacy, y: 2 - preset.arousal }
}

export function emotionPadPointerPosition(
  clientX: number,
  clientY: number,
  bounds: { left: number; top: number; width: number; height: number },
): EmotionPadPosition {
  return {
    x: clampCoordinate(((clientX - bounds.left) / Math.max(1, bounds.width)) * 5 - 0.5),
    y: clampCoordinate(((clientY - bounds.top) / Math.max(1, bounds.height)) * 5 - 0.5),
  }
}

export function nearestEmotionPreset(position: EmotionPadPosition) {
  return canvasEmotionPresets[
    Math.round(clampCoordinate(position.y)) * 5 + Math.round(clampCoordinate(position.x))
  ]
}
