import type {
  CanvasFaceAdjustments,
  CanvasGazePresetId,
  CanvasMouthPresetId,
  FaceFeaturePreset,
} from '../types'
import { neutralEmotionPreset } from './presets'

export const defaultFaceAdjustments: CanvasFaceAdjustments = {
  presetId: neutralEmotionPreset.id,
  gazeId: null,
  mouthId: null,
}

// 左右统一采用观看者所见画面的方向；不要求人物转头。
export const gazePresets: FaceFeaturePreset<CanvasGazePresetId>[] = [
  {
    id: 'up-left',
    labelKey: 'canvas.emotion.gaze.upLeft',
  },
  {
    id: 'up',
    labelKey: 'canvas.emotion.gaze.up',
  },
  {
    id: 'up-right',
    labelKey: 'canvas.emotion.gaze.upRight',
  },
  {
    id: 'left',
    labelKey: 'canvas.emotion.gaze.left',
  },
  {
    id: 'straight',
    labelKey: 'canvas.emotion.gaze.straight',
  },
  {
    id: 'right',
    labelKey: 'canvas.emotion.gaze.right',
  },
  {
    id: 'down-left',
    labelKey: 'canvas.emotion.gaze.downLeft',
  },
  {
    id: 'down',
    labelKey: 'canvas.emotion.gaze.down',
  },
  {
    id: 'down-right',
    labelKey: 'canvas.emotion.gaze.downRight',
  },
]

export const mouthPresets: FaceFeaturePreset<CanvasMouthPresetId>[] = [
  {
    id: 'smirk',
    labelKey: 'canvas.emotion.mouth.smirk',
  },
  {
    id: 'laugh',
    labelKey: 'canvas.emotion.mouth.laugh',
  },
  {
    id: 'pucker',
    labelKey: 'canvas.emotion.mouth.pucker',
  },
  {
    id: 'sideways',
    labelKey: 'canvas.emotion.mouth.sideways',
  },
  {
    id: 'smile',
    labelKey: 'canvas.emotion.mouth.smile',
  },
  {
    id: 'pressed',
    labelKey: 'canvas.emotion.mouth.pressed',
  },
  {
    id: 'bite',
    labelKey: 'canvas.emotion.mouth.bite',
  },
  {
    id: 'open',
    labelKey: 'canvas.emotion.mouth.open',
  },
  {
    id: 'downturned',
    labelKey: 'canvas.emotion.mouth.downturned',
  },
]

export function hasFaceAdjustments(value: CanvasFaceAdjustments) {
  return value.presetId !== neutralEmotionPreset.id || Boolean(value.gazeId || value.mouthId)
}
