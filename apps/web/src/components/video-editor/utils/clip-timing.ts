import type { EditClip, MediaClip } from '../types'
import { subtitleTrackId } from './subtitles'

export const MIN_CLIP_DURATION = 0.1

export function clipDuration(clip: EditClip) {
  return clip.kind === 'text' ? clip.duration : (clip.out - clip.in) / clip.speed
}
export function isMainClip(clip: EditClip): clip is MediaClip & { kind: 'video'; overlay?: false } {
  return clip.kind === 'video' && !clip.overlay
}
export function trackId(clip: EditClip) {
  if (isMainClip(clip)) return 'video'
  if (clip.kind === 'text' && clip.textType === 'subtitle') return subtitleTrackId(clip)
  return clip.trackId ?? clip.id
}
export function maxTransitionDuration(left: EditClip, right: EditClip) {
  return Math.min(10, 2 * clipDuration(left), 2 * clipDuration(right))
}
