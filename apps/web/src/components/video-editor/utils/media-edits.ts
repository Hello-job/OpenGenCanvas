import { clipDuration, trackId } from './clip-timing'
import type { EditClip, MediaClip, VideoEditDocument } from '../types'

export function selectedMedia(clips: EditClip[], ids: string[]) {
  if (ids.length < 2) return
  const selected = clips.filter((c): c is MediaClip => c.kind !== 'text' && ids.includes(c.id))
  if (selected.length !== ids.length || selected.some((c) => c.kind !== selected[0].kind)) return
  return selected
}

// 同一次属性编辑先计算每个镜头的新时长，再统一移动同轨后续镜头，整批只写一次历史。
export function updateMediaClips(doc: VideoEditDocument, updates: MediaClip[]) {
  const changes = new Map(updates.map((c) => [c.id, c]))
  const shifted = new Map<string, number>()
  const ends = new Map<string, number>()
  const retimed = new Set<string>()
  for (const clip of doc.clips) {
    const next = changes.get(clip.id)
    if (!next || clip.kind === 'text') continue
    if (next.fadeIn !== clip.fadeIn || next.fadeOut !== clip.fadeOut)
      changes.set(clip.id, { ...next, fadeRange: undefined })
    if (next.speed !== clip.speed || (clip.source.kind === 'image' && next.out !== clip.out))
      retimed.add(trackId(clip))
  }
  const affected = doc.clips.filter((clip) => retimed.has(trackId(clip)))
  for (const clip of affected.sort((a, b) => a.start - b.start)) {
    if (clip.kind === 'text') continue
    const track = trackId(clip)
    const next = changes.get(clip.id) ?? clip
    if (doc.freeMain && clip.kind === 'video') {
      if ((ends.get(track) ?? 0) > next.start + 1e-7) return doc
      ends.set(track, next.start + clipDuration(next))
      continue
    }
    const offset = shifted.get(track) ?? 0
    if (offset)
      changes.set(clip.id, {
        ...next,
        start: clip.start + offset,
      })
    shifted.set(track, offset + clipDuration(next) - clipDuration(clip))
  }
  return { ...doc, clips: doc.clips.map((c) => changes.get(c.id) ?? c) }
}
