export type EditSource = {
  id: string
  url: string
  label: string
  kind: 'video' | 'audio' | 'image'
  duration: number
  width: number
  height: number
}

export const EDIT_ASPECT_RATIOS = ['21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const
export type EditAspectRatio =
  | (typeof EDIT_ASPECT_RATIOS)[number]
  | { width: number; height: number; pixels?: true }
export const EDIT_FRAME_RATES = [24, 25, 30, 50, 60] as const
export const EDIT_RESOLUTIONS = [480, 720, 1080] as const
export const EDIT_TRANSITIONS = [
  'dissolve',
  'black',
  'white',
  'zoomin',
  'wipeleft',
  'wiperight',
  'wipeup',
  'wipedown',
  'slideleft',
  'slideright',
  'slideup',
  'slidedown',
  'vertopen',
  'horzopen',
  'circleopen',
  'windleft',
  'windright',
  'windup',
  'winddown',
  'circleclose',
  'circlecrop',
  'rectcrop',
] as const
export type ClipTransition = {
  from: string
  kind: (typeof EDIT_TRANSITIONS)[number]
  duration: number
  /** 相邻转场挤占空间时保留原时长，空间恢复后自动还原。 */
  requestedDuration?: number
}

export const hueBands = [
  'red',
  'orange',
  'yellow',
  'green',
  'cyan',
  'blue',
  'purple',
  'magenta',
] as const
export type HueBand = (typeof hueBands)[number]
export type HslAdjustment = {
  hue: number
  saturation: number
  lightness: number
}
export type ClipColorAdjustment = {
  /** 旧工程未标记时保持原有亮度和 HSL 算法。 */
  formulaVersion?: 1
  strength?: number
  /** 导入表为 33³ RGB16 小端 Base64。内置预设保存从暗到亮的 RGB 色阶和原片色度系数。 */
  lut?: { name: string; intensity: number } & (
    | { data: string }
    | { palette: number[]; chroma: number }
  )
  highlights?: number
  shadows?: number
  temperature?: number
  tint?: number
  vignette?: number
  grain?: number
  sharpen?: number
  hsl?: Partial<Record<HueBand, HslAdjustment>>
  exposure: number
  contrast: number
  saturation: number
}

export type MediaClip = {
  id: string
  kind: 'video' | 'audio'
  source: EditSource
  trackId?: string
  overlay?: boolean
  gapBefore?: number
  audioSeparatedFrom?: string
  transition?: ClipTransition
  transform?: { x: number; y: number; scale: number; scaleY?: number }
  opacity?: number
  colorAdjustment?: ClipColorAdjustment
  start: number
  in: number
  out: number
  speed: number
  volume: number
  muted: boolean
  fadeIn: number
  fadeOut: number
  /** Original source interval used to preserve fades across cuts. */
  fadeRange?: { in: number; out: number; speed: number }
}

export const TEXT_ANIMATIONS = {
  enter: ['fadeIn', 'springUp', 'blurIn', 'zoomIn', 'slideLeft', 'slideRight', 'wipeIn'],
  exit: ['fadeOut', 'slideDown', 'blurOut', 'zoomOut', 'exitRight', 'exitLeft', 'wipeOut'],
  loop: ['pulse', 'wave'],
} as const

export type TextAnimation = {
  [K in keyof typeof TEXT_ANIMATIONS]?: {
    kind: (typeof TEXT_ANIMATIONS)[K][number]
    duration: number
  }
}

export const TEXT_FONTS = [
  'sans-serif',
  'serif',
  'monospace',
  'system-ui',
  'PingFang SC',
  'Songti SC',
  'Kaiti SC',
  'Microsoft YaHei',
  'SimSun',
  'Arial',
  'Georgia',
  'Times New Roman',
  'Courier New',
  'Impact',
] as const

export type TextClip = {
  id: string
  kind: 'text'
  textType?: 'subtitle'
  presetId?: string
  textOpacity?: number
  highlightOpacity?: number
  highlightBackgroundOpacity?: number
  hidden?: boolean
  start: number
  duration: number
  text: string
  trackId?: string
  bold?: boolean
  italic?: boolean
  align?: 'left' | 'center' | 'right'
  maxWidth?: number
  animation?: TextAnimation
  textScale?: number
  strokeOpacity?: number
  strokeWidth?: number
  strokeColor?: string
  backgroundRadius?: number
  backgroundBlur?: number
  wordHighlight?: boolean
  highlightColor?: string
  highlightBackground?: string
  fontWeight?: number
  backgroundColor?: string
  backgroundOpacity?: number
  fontFamily?: (typeof TEXT_FONTS)[number]
  letterSpacing?: number
  lineHeight?: number
  fontSize: number
  color: string
  x: number
  y: number
}

export type SubtitleClip = TextClip & { textType: 'subtitle' }

export type EditClip = MediaClip | TextClip
export type ColorClip = {
  id: string
  trackId: string
  start: number
  duration: number
  name?: string
  colorAdjustment: ClipColorAdjustment
}
export type VideoEditDocument = {
  colorClips?: ColorClip[]
  version: 1
  colorPresets?: { name: string; color: ClipColorAdjustment }[]
  freeMain?: boolean
  trackOrder?: string[]
  aspectRatio?: EditAspectRatio
  resolution?: (typeof EDIT_RESOLUTIONS)[number]
  frameRate?: (typeof EDIT_FRAME_RATES)[number]
  targetDuration?: number
  importedSources?: string[]
  clips: EditClip[]
  tracks?: Record<string, { hidden?: boolean; muted?: boolean; colorTracksAbove?: number }>
}

export type VideoEditorSource = Pick<EditSource, 'id' | 'url' | 'label' | 'kind'>
export type VideoEditorTranslate = (key: string, values?: Record<string, string | number>) => string
export type VideoEditorServices = {
  loadSource?: (source: VideoEditorSource, signal: AbortSignal) => Promise<EditSource>
  loadThumbnails?: (url: string, signal: AbortSignal) => Promise<string[]>
  loadWaveform?: (url: string) => Promise<number[]>
  probeAudio?: (url: string, signal: AbortSignal) => Promise<boolean>
}
export type VideoEditorExportSettings = {
  fileName?: string
  frameRate?: VideoEditDocument['frameRate']
  mute?: boolean
  resolution: (typeof EDIT_RESOLUTIONS)[number]
  format: 'mp4' | 'mov' | 'webm'
}
export type VideoEditorExportRequest = {
  settings: VideoEditorExportSettings
  document: VideoEditDocument
  destination: string
  signal: AbortSignal
  onProgress: (percent: number) => void
}
export type VideoEditorOptions = {
  value: VideoEditDocument
  sources: VideoEditorSource[]
  onChange: (document: VideoEditDocument) => void
  readOnly?: boolean
  autoImport?: boolean | ((source: VideoEditorSource) => boolean)
  services?: VideoEditorServices
  translate?: VideoEditorTranslate
  onExport?: (request: VideoEditorExportRequest) => Promise<string | void>
}
export type VideoEditorProps = VideoEditorOptions & {
  className?: string
  recommendedResolution?: VideoEditorExportSettings['resolution']
  exportActions?: { id: string; label: string }[]
  onClose?: () => void
}
