import { useState } from 'react'

const palette = ['mint', 'blue', 'peach', 'lilac', 'aqua', 'sand'] as const
export type AudioTrackColor = (typeof palette)[number]

// 颜色仅属于当前编辑视图。换位、增删其他轨道时保留已有颜色，不写入工程。
export function useAudioTrackColors(ids: string[]) {
  const [colors, setColors] = useState(
    () => new Map(ids.map((id, index) => [id, palette[index % palette.length]])),
  )
  if (colors.size === ids.length && ids.every((id) => colors.has(id))) return colors

  const next = new Map<string, AudioTrackColor>()
  const usage = new Map<AudioTrackColor, number>()
  for (const id of ids) {
    const color = colors.get(id)
    if (!color) continue
    next.set(id, color)
    usage.set(color, (usage.get(color) ?? 0) + 1)
  }
  for (const id of ids) {
    if (next.has(id)) continue
    const color = palette.reduce((a, b) => ((usage.get(a) ?? 0) <= (usage.get(b) ?? 0) ? a : b))
    next.set(id, color)
    usage.set(color, (usage.get(color) ?? 0) + 1)
  }
  setColors(next)
  return next
}
