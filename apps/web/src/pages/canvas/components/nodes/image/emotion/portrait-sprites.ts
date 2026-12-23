import emotionSpriteBounds from './emotion-sprite-frames.json'

export const portraitSpriteAtlases = {
  emotion: { file: 'female-bust-25-v4.png', columns: 5, size: 1254 },
  gaze: { file: 'gaze-9-v1.png', columns: 3, size: 1254 },
  mouth: { file: 'mouth-9-v1.png', columns: 3, size: 1254 },
} as const

export type PortraitSpriteKind = keyof typeof portraitSpriteAtlases

export function portraitSpriteUrl(kind: PortraitSpriteKind, revision = 0) {
  return `${import.meta.env.BASE_URL}canvas/emotions/${portraitSpriteAtlases[kind].file}${revision ? `?retry=${revision}` : ''}`
}

export function portraitSpriteRect(kind: PortraitSpriteKind, index: number) {
  const { size, columns } = portraitSpriteAtlases[kind]
  const cell = size / columns
  if (kind === 'emotion') {
    // v4 图集的实际人物间距不是等分网格；按实测胸像边界对齐，保留中性帧的显示比例。
    const [x, y, width, height] = emotionSpriteBounds[index]
    const neutral = emotionSpriteBounds[12]
    const cropWidth = (width * cell) / neutral[2]
    const cropHeight = (height * cell) / neutral[3]
    return [
      x - (cropWidth - width) / 2,
      y - (cropHeight - height) / 2,
      cropWidth,
      cropHeight,
    ] as const
  }
  return [(index % columns) * cell, Math.floor(index / columns) * cell, cell, cell] as const
}
