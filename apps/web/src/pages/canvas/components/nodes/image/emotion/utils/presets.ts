// 改编自 Open AI Canvas（MIT）。
import type { CanvasEmotionPreset } from '../types'

const labels = [
  ['大笑', '开心', '惊喜', '吃惊', '害怕'],
  ['愉快', '期待', '认真', '警惕', '紧张'],
  ['温柔', '微笑', '自然', '严肃', '冷漠'],
  ['安心', '放松', '疲惫', '失落', '难过'],
  ['满足', '平静', '冷淡', '委屈', '绝望'],
] as const

export const canvasEmotionPresets: CanvasEmotionPreset[] = labels.flatMap((row, rowIndex) =>
  row.map((label, columnIndex) => {
    const intimacy = (2 - columnIndex) as CanvasEmotionPreset['intimacy']
    const arousal = (2 - rowIndex) as CanvasEmotionPreset['arousal']
    return {
      id: `emotion-${intimacy}-${arousal}`,
      label,
      labelKey: `canvas.emotion.preset${rowIndex * 5 + columnIndex}`,
      intimacy,
      arousal,
    }
  }),
)

export const neutralEmotionPreset = canvasEmotionPresets.find(
  (preset) => preset.intimacy === 0 && preset.arousal === 0,
)!
