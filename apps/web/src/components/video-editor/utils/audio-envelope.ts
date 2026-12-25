import type { MediaClip } from '../types'

export function audioEnvelope(clip: MediaClip) {
  const range = clip.fadeRange ?? clip
  const duration = (range.out - range.in) / range.speed
  return {
    offset: (clip.in - range.in) / range.speed,
    rate: clip.speed / range.speed,
    duration,
    fadeIn: Math.min(clip.fadeIn, duration),
    fadeOut: Math.min(clip.fadeOut, duration),
  }
}

export function gainToDb(volume: number) {
  return volume > 0 ? Math.max(-60, 20 * Math.log10(volume)) : -60
}

export function dbToGain(db: number) {
  return db <= -60 ? 0 : 10 ** (db / 20)
}
