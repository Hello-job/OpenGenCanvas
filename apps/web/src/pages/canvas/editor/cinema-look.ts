import type { SavedNode } from '@/types/canvas'
import { cinemaStylePresets, videoDirections } from '@/constants/cinema-kit'

export type CinemaLook = NonNullable<SavedNode['data']['cinemaLook']>
export type CinemaPalette = NonNullable<CinemaLook['palette']>
export type CinemaVideo = NonNullable<CinemaLook['video']>
export type CinemaLight = NonNullable<CinemaVideo['lights']>[number]
export const filmFields = ['genre', 'era', 'pace'] as const
export const cameraFields = ['camera', 'lens', 'aperture'] as const
const videoFields = [...filmFields, ...cameraFields, 'lighting'] as const

const isColor = (value: unknown) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
const percent = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100

function isLight(value: unknown): value is CinemaLight {
  if (!value || typeof value !== 'object') return false
  // Accept legacy light positions for old canvases and clipboard data only.
  const located = 'x' in value || 'y' in value
  if (
    located &&
    !('direction' in value && 'x' in value && 'y' in value && percent(value.x) && percent(value.y))
  )
    return false
  if (
    'direction' in value &&
    (typeof value.direction !== 'string' ||
      !Object.hasOwn(videoDirections.direction, value.direction))
  )
    return false
  if (Object.keys(value).length !== (located ? 6 : 'direction' in value ? 4 : 3)) return false
  return (
    'color' in value &&
    isColor(value.color) &&
    'brightness' in value &&
    percent(value.brightness) &&
    'diffusion' in value &&
    percent(value.diffusion)
  )
}

function isVideo(value: unknown): value is CinemaVideo {
  if (!value || typeof value !== 'object' || !Object.keys(value).length) return false
  return Object.entries(value).every(([key, item]) => {
    if (key === 'lights')
      return (
        !('lighting' in value) &&
        Array.isArray(item) &&
        item.length >= 1 &&
        item.length <= 2 &&
        item.every(isLight)
      )
    return videoFields.some(
      (field) =>
        field === key && typeof item === 'string' && Object.hasOwn(videoDirections[field], item),
    )
  })
}

const label = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.trim() === value &&
  value.length > 0 &&
  [...value].length <= 64 &&
  !/\p{Cc}/u.test(value)

export function isCinemaLook(value: unknown, kind: 'image' | 'video'): value is CinemaLook {
  if (!value || typeof value !== 'object') return false
  if ('video' in value && (kind !== 'video' || !isVideo(value.video))) return false
  if ('style' in value && !label(value.style)) return false
  if (!('palette' in value)) return 'style' in value || 'video' in value
  const p = value.palette
  return (
    !!p &&
    typeof p === 'object' &&
    (!('strength' in p) || (kind === 'video' && percent(p.strength))) &&
    'name' in p &&
    label(p.name) &&
    'colors' in p &&
    Array.isArray(p.colors) &&
    p.colors.length > 0 &&
    p.colors.length <= 8 &&
    p.colors.every(isColor)
  )
}

export function cinemaDirections(look?: CinemaLook): string[] {
  const parts = []
  const video = look?.video
  if (video) {
    for (const field of videoFields) {
      const choices: Record<string, string> = videoDirections[field]
      const selected = video[field]
      if (selected) parts.push(choices[selected] + '。')
    }
    video.lights?.forEach((light, i) => {
      parts.push(
        `灯光 ${i + 1}：${light.color}，亮度 ${light.brightness}%，漫射 ${light.diffusion}%。`,
      )
    })
  }
  const palette = look?.palette?.strength === 0 ? undefined : look?.palette
  if (palette) {
    const strength = palette.strength == null ? '' : `，强度 ${palette.strength}%`
    parts.push(`配色：${palette.name}（${palette.colors.join('、')}）${strength}`)
  }
  if (look?.style) {
    const preset = cinemaStylePresets.find(({ name }) => name === look.style)
    const direction = preset ? '。' + preset.visual + (palette ? '' : preset.color) : ''
    parts.push('画面风格：' + look.style + direction)
  }
  return parts
}
