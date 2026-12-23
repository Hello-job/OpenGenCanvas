export type CanvasFaceBox = {
  id: string
  x: number
  y: number
  width: number
  height: number
  confidence?: number
  source: 'detected' | 'manual'
}

export type CanvasEmotionPreset = {
  id: string
  label: string
  labelKey: string
  intimacy: -2 | -1 | 0 | 1 | 2
  arousal: -2 | -1 | 0 | 1 | 2
}

/** 表情网格的连续位置，两个轴均为 0 到 4。 */
export type EmotionPadPosition = { x: number; y: number }

export type CanvasGazePresetId =
  | 'up-left'
  | 'up'
  | 'up-right'
  | 'left'
  | 'straight'
  | 'right'
  | 'down-left'
  | 'down'
  | 'down-right'

export type CanvasMouthPresetId =
  | 'smirk'
  | 'laugh'
  | 'pucker'
  | 'sideways'
  | 'smile'
  | 'pressed'
  | 'bite'
  | 'open'
  | 'downturned'

export type FaceAdjustmentTab = 'emotion' | 'gaze' | 'mouth'

export type CanvasFaceAdjustments = {
  presetId: string
  gazeId: CanvasGazePresetId | null
  mouthId: CanvasMouthPresetId | null
}

export type FaceFeaturePreset<Id extends string = string> = {
  id: Id
  labelKey: string
}
