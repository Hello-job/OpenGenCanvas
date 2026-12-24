import type { MediaKind } from '@/types/media'
export const MEDIA_UPLOAD_ACCEPT =
  '.pdf,.txt,.md,.json,.csv,.srt,.vtt,image/png,image/jpeg,image/webp,video/*,.mp4,.mov,.webm,.mkv,.m4v,audio/mpeg,audio/wav,audio/x-wav,audio/wave,.mp3,.wav'
export function mediaKind(file: { type: string; name: string }): MediaKind | undefined {
  if (['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return 'image'
  if (
    file.type.startsWith('video/') ||
    ((!file.type || file.type === 'application/octet-stream') &&
      /\.(mp4|mov|webm|mkv|m4v)$/i.test(file.name))
  )
    return 'video'
  if (
    ['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/wave'].includes(file.type) ||
    ((!file.type || file.type === 'application/octet-stream') && /\.(mp3|wav)$/i.test(file.name))
  )
    return 'audio'
}
export function validateMediaFile(file: { type: string; name: string; size: number }) {
  const kind = mediaKind(file)
  if (!kind) throw new Error('请选择图片、视频或 MP3/WAV 音频')
  const limit = kind === 'video' ? 256 : kind === 'audio' ? 32 : 30
  if (!file.size || file.size > limit * 1024 * 1024) throw new Error(`文件为空或超过 ${limit} MB`)
  return kind
}
