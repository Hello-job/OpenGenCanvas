import { EDIT_RESOLUTIONS } from '../types'
import type { EditClip, MediaClip, VideoEditDocument } from '../types'
import { isSubtitle, MAX_SUBTITLES } from './subtitles'
import { audioEnvelope } from './audio-envelope'
import { clipDuration, isMainClip, MIN_CLIP_DURATION, trackId } from './clip-timing'
import { timelineRows, trackOrderFor } from './timeline-tracks'
import { resolveTransitions } from './transition-seams'
import { followMainTrack, type LinkedTracks } from './linked-tracks'

export {
  clipDuration,
  isMainClip,
  maxTransitionDuration,
  MIN_CLIP_DURATION,
  trackId,
} from './clip-timing'

export { timelineRows }

export const EMPTY_EDIT: VideoEditDocument = { version: 1, clips: [] }

export const EDIT_FRAME_RATE = 30
export const MAX_STILL_DURATION = 36000
export function normalizeEdit(
  doc: VideoEditDocument,
  link?: { previous: VideoEditDocument; linked: LinkedTracks },
): VideoEditDocument {
  let cursor = 0
  const clips = doc.clips.map((clip) => {
    if (!isMainClip(clip)) return clip
    const next = { ...clip }
    if (doc.freeMain && clip.start > cursor + 1e-6) {
      next.gapBefore = clip.start - cursor
      cursor = clip.start
    } else delete next.gapBefore
    next.start = cursor
    cursor += clipDuration(clip)
    return next
  })
  const layout = { ...doc, clips }
  // 主轨联动可能移动或删除画中画片段，须在它们就位后再校验转场。
  const aligned = link ? followMainTrack(link.previous, layout, link.linked) : layout
  const result = { ...aligned, clips: resolveTransitions(aligned.clips) }
  if (doc.trackOrder) result.trackOrder = trackOrderFor(timelineRows(result), doc.trackOrder)
  return result
}
export function editDuration(doc: VideoEditDocument) {
  // 转场以切点为中心，不改变主轨片段的起止位置。
  return doc.clips.reduce(
    (end, clip) => (isMainClip(clip) ? Math.max(end, clip.start + clipDuration(clip)) : end),
    0,
  )
}
// 主轨末尾只用于排片。播放、成片和工程序列都保留其他轨道的尾部。
export function previewDuration(doc: VideoEditDocument) {
  const end = doc.clips.reduce((max, c) => Math.max(max, c.start + clipDuration(c)), 0)
  return (doc.colorClips ?? []).reduce((max, c) => Math.max(max, c.start + c.duration), end)
}
export function splitClip(doc: VideoEditDocument, id: string, time: number, newId: string) {
  const clip = doc.clips.find((c) => c.id === id)
  if (!clip) return doc
  if (isSubtitle(clip) && doc.clips.filter(isSubtitle).length >= MAX_SUBTITLES) return doc
  const offset = time - clip.start
  const duration = clipDuration(clip)
  if (offset < MIN_CLIP_DURATION || duration - offset < MIN_CLIP_DURATION) return doc
  let left: EditClip
  let right: EditClip
  if (clip.kind === 'text') {
    left = { ...clip, trackId: trackId(clip), duration: offset }
    right = {
      ...clip,
      trackId: trackId(clip),
      id: newId,
      start: time,
      duration: duration - offset,
    }
  } else {
    const cut = clip.in + offset * clip.speed
    const fadeRange = clip.fadeRange ?? {
      in: clip.in,
      out: clip.out,
      speed: clip.speed,
    }
    left = { ...clip, trackId: trackId(clip), out: cut, fadeRange }
    right = {
      ...clip,
      trackId: trackId(clip),
      id: newId,
      start: time,
      in: cut,
      fadeRange,
    }
  }
  return normalizeEdit({
    ...doc,
    clips: doc.clips.flatMap((c) => {
      if (c.id === id) return [left, right]
      if (c.kind === 'video' && c.transition?.from === id)
        return [{ ...c, transition: { ...c.transition, from: newId } }]
      return [c]
    }),
  })
}
export function moveVideo(doc: VideoEditDocument, id: string, direction: -1 | 1) {
  const clips = [...doc.clips]
  const indexes = clips.flatMap((c, i) => (isMainClip(c) ? [i] : []))
  const from = indexes.findIndex((i) => clips[i].id === id)
  const to = from + direction
  if (from < 0 || to < 0 || to >= indexes.length) return doc
  ;[clips[indexes[from]], clips[indexes[to]]] = [clips[indexes[to]], clips[indexes[from]]]
  return normalizeEdit({ ...doc, clips })
}
export function duplicateClip(doc: VideoEditDocument, id: string, newId: string) {
  const index = doc.clips.findIndex((clip) => clip.id === id)
  if (index < 0) return doc
  const clip = doc.clips[index]
  if (isSubtitle(clip) && doc.clips.filter(isSubtitle).length >= MAX_SUBTITLES) return doc
  const clips = [...doc.clips]
  clips.splice(index + 1, 0, {
    ...clip,
    id: newId,
    start: clip.start + clipDuration(clip),
  })
  return normalizeEdit({ ...doc, clips })
}
export function audioGain(clip: Exclude<EditClip, { kind: 'text' }>, time: number) {
  if (clip.muted) return 0
  const offset = time - clip.start
  const remaining = clipDuration(clip) - offset
  if (offset < 0 || remaining <= 0) return 0
  const envelope = audioEnvelope(clip)
  const position = envelope.offset + offset * envelope.rate
  const { fadeIn, fadeOut } = envelope
  return (
    clip.volume *
    Math.max(0, Math.min(1, fadeIn > 0 ? position / fadeIn : 1)) *
    Math.max(0, Math.min(1, fadeOut > 0 ? (envelope.duration - position) / fadeOut : 1))
  )
}
export function outputSize(width: number, height: number, resolution: 480 | 720 | 1080 = 1080) {
  const ratio = Math.min(1, (resolution * 16) / 9 / width, resolution / height)
  return {
    width: Math.max(2, Math.floor((width * ratio) / 2) * 2),
    height: Math.max(2, Math.floor((height * ratio) / 2) * 2),
  }
}
export function nearestResolution(width: number, height: number) {
  const short = Math.min(width, height)
  return EDIT_RESOLUTIONS.reduce((best, n) =>
    Math.abs(n - short) < Math.abs(best - short) ? n : best,
  )
}
export function projectSize(
  doc: VideoEditDocument,
  resolution: 480 | 720 | 1080 = doc.resolution ?? 1080,
) {
  const ratio = doc.aspectRatio
  if (
    typeof ratio === 'object' &&
    ratio.pixels &&
    resolution === nearestResolution(ratio.width, ratio.height)
  )
    return {
      width: Math.max(2, 2 * Math.round(ratio.width / 2)),
      height: Math.max(2, 2 * Math.round(ratio.height / 2)),
    }
  const first =
    doc.clips.find(isMainClip) ?? doc.clips.find((c): c is MediaClip => c.kind === 'video')
  if (ratio || doc.resolution) {
    let w = first?.source.width || 1920,
      h = first?.source.height || 1080
    if (typeof ratio === 'string') [w, h] = ratio.split(':').map(Number)
    else if (ratio) ({ width: w, height: h } = ratio)
    const unit = resolution / Math.min(w, h)
    return {
      width: 2 * Math.round((w * unit) / 2),
      height: 2 * Math.round((h * unit) / 2),
    }
  }
  return outputSize(first?.source.width ?? 1920, first?.source.height ?? 1080, resolution)
}
export function formatTime(time: number) {
  const value = Math.max(0, time)
  return `${Math.floor(value / 60)
    .toString()
    .padStart(2, '0')}:${(value % 60).toFixed(1).padStart(4, '0')}`
}

export function clipHidden(doc: VideoEditDocument, clip: EditClip) {
  return Boolean((clip.kind === 'text' && clip.hidden) || doc.tracks?.[trackId(clip)]?.hidden)
}
export function clipMuted(doc: VideoEditDocument, clip: EditClip) {
  return Boolean(
    doc.tracks?.[trackId(clip)]?.muted ||
    (clip.kind !== 'text' && clip.muted) ||
    (clip.kind === 'audio' && clipHidden(doc, clip)),
  )
}
export function trimClip(
  clip: EditClip,
  edge: 'in' | 'out',
  delta: number,
  freeMain = false,
): EditClip {
  const duration = clipDuration(clip)
  if (edge === 'in') {
    let amount = Math.min(duration - MIN_CLIP_DURATION, delta)
    if (clip.kind === 'text') {
      amount = Math.max(-clip.start, amount)
      return {
        ...clip,
        start: clip.start + amount,
        duration: duration - amount,
      }
    }
    amount = Math.max(-clip.in / clip.speed, amount)
    if (!isMainClip(clip) || freeMain) amount = Math.max(-clip.start, amount)
    return {
      ...clip,
      in: clip.in + amount * clip.speed,
      start: isMainClip(clip) && !freeMain ? clip.start : clip.start + amount,
    }
  }
  if (clip.kind === 'text')
    return { ...clip, duration: Math.max(MIN_CLIP_DURATION, duration + delta) }
  return {
    ...clip,
    out: Math.min(
      clip.source.kind === 'image'
        ? clip.in + MAX_STILL_DURATION * clip.speed
        : clip.source.duration,
      Math.max(clip.in + MIN_CLIP_DURATION * clip.speed, clip.out + delta * clip.speed),
    ),
  }
}
export function trimToPlayhead(
  doc: VideoEditDocument,
  id: string,
  time: number,
  edge: 'in' | 'out',
) {
  const clip = doc.clips.find((c) => c.id === id)
  if (!clip || time <= clip.start || time >= clip.start + clipDuration(clip)) return doc
  const delta = edge === 'in' ? time - clip.start : time - clip.start - clipDuration(clip)
  return normalizeEdit({
    ...doc,
    clips: doc.clips.map((c) => (c.id === id ? trimClip(c, edge, delta, doc.freeMain) : c)),
  })
}
export function snapTime(value: number, points: number[], threshold: number) {
  let result = value
  let distance = threshold
  for (const point of points) {
    const next = Math.abs(value - point)
    if (next < distance) {
      distance = next
      result = point
    }
  }
  return Math.max(0, result)
}
export function formatClock(time: number) {
  const seconds = Math.max(0, Math.floor(time))
  return `${Math.floor(seconds / 60)
    .toString()
    .padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`
}

export function adjacentEditFrame(time: number, direction: -1 | 1, frameRate = EDIT_FRAME_RATE) {
  const frame = time * frameRate
  const epsilon = 1e-7
  if (direction > 0) return (Math.floor(frame + epsilon) + 1) / frameRate
  return (Math.ceil(frame - epsilon) - 1) / frameRate
}

export function formatEditTimecode(time: number, frameRate = EDIT_FRAME_RATE) {
  const frame = Math.max(0, Math.floor(time * frameRate + 1e-7))
  const seconds = Math.floor(frame / frameRate)
  return `${formatClock(seconds)}:${String(frame % frameRate).padStart(2, '0')}`
}
