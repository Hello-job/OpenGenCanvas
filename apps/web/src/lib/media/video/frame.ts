import type { VideoFrameKind } from '@/types/video-tools'
const clampNumber = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

const LAST_FRAME_OFFSET_SECONDS = 1 / 30

export function formatVideoTime(value: number) {
  const safeValue = Number.isFinite(value) && value > 0 ? value : 0
  const totalSeconds = Math.floor(safeValue)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  }

  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

export function resolveVideoFrameTime(kind: VideoFrameKind, currentTime: number, duration: number) {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0
  const safeCurrentTime = Number.isFinite(currentTime) ? currentTime : 0

  if (kind === 'first') return 0
  if (kind === 'last' && safeDuration > 0) {
    return Math.max(0, safeDuration - LAST_FRAME_OFFSET_SECONDS)
  }

  return safeDuration > 0
    ? clampNumber(safeCurrentTime, 0, safeDuration)
    : Math.max(0, safeCurrentTime)
}
