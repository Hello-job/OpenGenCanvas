import { expect, it } from 'vitest'
import {
  canvasEmotionPresets,
  neutralEmotionPreset,
} from '../components/nodes/image/emotion/utils/presets'
import {
  emotionPresetPosition,
  nearestEmotionPreset,
} from '../components/nodes/image/emotion/utils/emotion-pad'

it('keeps all 25 portrait cells aligned with their controls and saved identifiers', () => {
  expect(new Set(canvasEmotionPresets.map((cell) => cell.id)).size).toBe(25)
  expect(neutralEmotionPreset).toMatchObject({ id: 'emotion-0-0', label: '自然' })
  expect(canvasEmotionPresets[0].id).toBe('emotion-2-2')
  expect(canvasEmotionPresets.at(-1)?.id).toBe('emotion--2--2')
  for (const preset of canvasEmotionPresets) {
    expect(nearestEmotionPreset(emotionPresetPosition(preset))).toBe(preset)
    expect(preset.label).not.toBe(preset.labelKey)
  }
})
