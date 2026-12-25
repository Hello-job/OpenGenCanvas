import { linkedAnchor, type LinkedTracks } from './linked-tracks'
import { overlapsTrack } from './move-timeline-clips'
import { isMainClip, normalizeEdit, trackId } from './timeline'
import type { ColorClip, EditClip, VideoEditDocument } from '../types'

export function copyTimelineClips(
  doc: VideoEditDocument,
  selection: readonly string[],
  linked?: LinkedTracks,
) {
  const ids = new Set(selection)
  const main = doc.clips.filter(isMainClip).reverse()
  const selected = (clip: EditClip | ColorClip) => {
    if (ids.has(clip.id)) return true
    const parent = linked && linkedAnchor(main, clip, linked)
    return parent && ids.has(parent.id)
  }
  return {
    clips: doc.clips.filter(selected),
    colors: doc.colorClips?.filter(selected) ?? [],
  }
}

export function pasteTimelineClips(
  doc: VideoEditDocument,
  { clips: copied, colors }: ReturnType<typeof copyTimelineClips>,
  at: number,
  linked?: LinkedTracks,
) {
  const ids = new Map(copied.map((clip) => [clip.id, crypto.randomUUID()]))
  const start = Math.min(...(copied.length ? copied : colors).map((c) => c.start))
  const inserted = copied.map((clip) => {
    const copy = {
      ...clip,
      id: ids.get(clip.id)!,
      start: at + clip.start - start,
      trackId: trackId(clip),
    }
    if (copy.kind === 'video' && copy.transition) {
      const from = ids.get(copy.transition.from)
      if (from) copy.transition = { ...copy.transition, from }
      else delete copy.transition
    }
    if (copy.kind === 'audio' && copy.audioSeparatedFrom)
      copy.audioSeparatedFrom = ids.get(copy.audioSeparatedFrom)
    return copy
  })
  const grades = colors.map((c) => ({
    ...c,
    id: crypto.randomUUID(),
    start: at + c.start - start,
  }))
  const main = inserted.filter(isMainClip)
  const other = inserted.filter((clip) => !isMainClip(clip))
  const clips = [...doc.clips]
  let layout = doc
  if (main.length) {
    const index = clips.findIndex((clip) => isMainClip(clip) && clip.start >= at)
    clips.splice(index < 0 ? clips.length : index, 0, ...main)
    // 主轨磁吸会挪动粘贴位置，副轨跟随对应镜头，保持相对偏移。
    layout = normalizeEdit({ ...doc, clips }, linked ? { previous: doc, linked } : undefined)
    const starts = new Map(layout.clips.map((clip) => [clip.id, clip.start]))
    const reversed = [...main].reverse()
    for (const clip of [...other, ...grades]) {
      const anchor = reversed.find((c) => c.start <= clip.start) ?? main[0]
      clip.start = Math.max(0, clip.start + starts.get(anchor.id)! - anchor.start)
    }
  }
  // 按主轨联动后的空位判断，原轨有冲突时整组换轨，并保留可见和静音状态。
  const moved = new Map<string, string>()
  for (const clip of other)
    if (!moved.has(clip.trackId) && overlapsTrack(layout.clips, clip))
      moved.set(clip.trackId, crypto.randomUUID())
  for (const grade of grades)
    if (
      !moved.has(grade.trackId) &&
      layout.colorClips?.some(
        (c) =>
          c.trackId === grade.trackId &&
          c.start < grade.start + grade.duration - 1e-6 &&
          grade.start < c.start + c.duration - 1e-6,
      )
    )
      moved.set(grade.trackId, crypto.randomUUID())
  for (const clip of [...other, ...grades]) clip.trackId = moved.get(clip.trackId) ?? clip.trackId
  let tracks = doc.tracks
  for (const [from, to] of moved) if (tracks?.[from]) tracks = { ...tracks, [to]: tracks[from] }
  return {
    doc: {
      ...doc,
      clips: [...clips, ...other],
      ...(tracks ? { tracks } : {}),
      ...(grades.length ? { colorClips: [...(doc.colorClips ?? []), ...grades] } : {}),
    },
    ids,
  }
}
