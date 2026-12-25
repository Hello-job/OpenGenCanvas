import { clipDuration, isMainClip, trackId } from './clip-timing'
import { placeTracks, timelineRows, trackOrderFor } from './timeline-tracks'
import { isSubtitle } from './subtitles'
import type { EditClip, VideoEditDocument } from '../types'

export type TrackInsertion = {
  before: string
  beforeTrack?: string
  colorTracksAbove?: number
}

export function sameTrackKind(a: EditClip, b: EditClip) {
  return a.kind === b.kind && isSubtitle(a) === isSubtitle(b)
}

export function overlapsTrack(clips: readonly EditClip[], moving: EditClip) {
  return clips.some(
    (clip) =>
      clip.id !== moving.id &&
      trackId(clip) === trackId(moving) &&
      clip.start < moving.start + clipDuration(moving) - 1e-6 &&
      moving.start < clip.start + clipDuration(clip) - 1e-6,
  )
}

export function insertTimelineTracks(
  doc: VideoEditDocument,
  ids: readonly string[],
  delta: number,
  { before, beforeTrack, colorTracksAbove }: TrackInsertion,
): VideoEditDocument {
  const selected = new Set(ids)
  const group = doc.clips.filter((clip) => selected.has(clip.id))
  const rest = doc.clips.filter((clip) => !selected.has(clip.id))
  if (!group[0] || group.some((clip) => !sameTrackKind(clip, group[0]))) return doc
  const rows = timelineRows(doc)
  const offset = Math.max(delta, -Math.min(...group.map((clip) => clip.start)))
  const remaining = new Set(rest.map(trackId))
  const destinations = new Map<string, string>()
  let tracks = doc.tracks
  const moved = group.map((clip): EditClip => {
    const from = trackId(clip)
    let to = destinations.get(from)
    if (!to) {
      to = from === 'video' || remaining.has(from) ? crypto.randomUUID() : from
      destinations.set(from, to)
      const settings = doc.tracks?.[from]
      if (
        (to !== from && settings) ||
        (colorTracksAbove !== undefined && colorTracksAbove !== (settings?.colorTracksAbove ?? 0))
      )
        tracks = {
          ...tracks,
          [to]: {
            ...settings,
            ...(colorTracksAbove !== undefined && { colorTracksAbove }),
          },
        }
    }
    if (to === from && offset === 0) return clip
    const next = { ...clip, start: clip.start + offset }
    if (to !== from) next.trackId = to
    if (isMainClip(next)) return { ...next, overlay: true, gapBefore: undefined }
    return next
  })
  const at = beforeTrack ? rest.findIndex((clip) => trackId(clip) === beforeTrack) : -1
  // 旧工程按数组从底到顶读取画中画，保留对应的片段顺序。
  let index = at < 0 ? rest.length : at
  if (group[0].kind === 'video') index = at + 1
  rest.splice(index, 0, ...moved)
  const idsByRow = rows.flatMap((row) => destinations.get(row.id) ?? [])
  const trackOrder = trackOrderFor(rows, [...(doc.trackOrder ?? []), ...destinations.keys()])
  const base = {
    ...doc,
    trackOrder,
    clips: rest,
    ...(tracks ? { tracks } : {}),
  }
  const next = placeTracks(base, idsByRow, before)
  if (next === base && tracks === doc.tracks && moved.every((c, i) => c === group[i])) return doc
  return next
}

export function moveTimelineClips(
  doc: VideoEditDocument,
  ids: readonly string[],
  delta: number,
  destination?: string,
  mainSlot?: { before?: string },
) {
  const selected = new Set(ids)
  const group = doc.clips.filter((clip) => selected.has(clip.id))
  const rest = doc.clips.filter((clip) => !selected.has(clip.id))
  const offset = Math.max(delta, -Math.min(...group.map((c) => c.start)))
  const target = rest.find((c) => trackId(c) === destination)
  if (destination) {
    const clip = group[0]
    if (
      !clip ||
      group.some((item) => !sameTrackKind(item, clip) || trackId(item) !== trackId(clip)) ||
      doc.colorClips?.some((c) => c.trackId === destination) ||
      (destination === 'video' && clip.kind !== 'video') ||
      (target && !sameTrackKind(clip, target))
    )
      return doc
  }
  const moved = group.map((clip): EditClip => {
    const next = { ...clip, start: clip.start + offset }
    if (!destination || destination === trackId(clip)) return next
    if (next.kind === 'video')
      return {
        ...next,
        overlay: destination !== 'video',
        trackId: destination,
        gapBefore: undefined,
      }
    return { ...next, trackId: destination }
  })
  const main = moved.filter(isMainClip)
  if (moved.some((c) => (!isMainClip(c) || doc.freeMain) && overlapsTrack(rest, c))) return doc
  let clips: EditClip[]
  if (!main.length) {
    const updates = new Map(moved.map((c) => [c.id, c]))
    clips = doc.clips.map((c) => updates.get(c.id) ?? c)
  } else {
    // 磁吸主轨按抓取点换位，自由主轨仍按片段起点排序。
    const at = mainSlot
      ? rest.findIndex((c) => c.id === mainSlot.before)
      : rest.findIndex((c) => isMainClip(c) && main[0].start < c.start + clipDuration(c) / 2)
    rest.splice(at < 0 ? rest.length : at, 0, ...moved)
    clips = rest
  }
  const result = { ...doc, clips }
  // 换轨可能改变素材首次出现的位置。旧工程仅在剩余行会跳位时才补充显式顺序。
  if (
    destination &&
    !doc.trackOrder?.includes('video') &&
    group.some((c) => trackId(c) !== destination)
  ) {
    const current = timelineRows(result)
    const remaining = new Set(current.map((r) => r.id))
    const previous = timelineRows(doc).filter((row) => remaining.has(row.id))
    if (previous.some((row, i) => current[i].id !== row.id))
      result.trackOrder = trackOrderFor(previous, [destination])
  }
  return result
}
