import { imageToolLabel } from '../../tool-labels'
import type { CanvasEmotionPreset } from '../types'

// The sprite sheet and the keyboard grid share row-major indices.
const axis = [2, 1, 0, -1, -2] as const
const size = axis.length
export const canvasEmotionPresets = Array.from(
  { length: size ** 2 },
  (_, index): CanvasEmotionPreset => {
    const intimacy = axis[index % size]
    const arousal = axis[Math.floor(index / size)]
    const labelKey = 'canvas.emotion.preset' + index
    return {
      id: ['emotion', intimacy, arousal].join('-'),
      intimacy,
      arousal,
      labelKey,
      label: imageToolLabel(labelKey),
    }
  },
)
export const neutralEmotionPreset =
  canvasEmotionPresets[Math.floor(canvasEmotionPresets.length / 2)]
