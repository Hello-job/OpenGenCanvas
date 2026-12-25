import { clipDuration, editDuration, isMainClip, trackId } from './timeline'
import { placeTracks } from './timeline-tracks'
import type { MediaClip, VideoEditDocument } from '../types'

export type MediaPlacement = { time: number; row?: string; before?: string }

// 主轨吸附到最近的切点。副轨从指针处开始，优先复用落点轨道，再找有空位的同类轨道。
export function mediaPlacement(
  doc: VideoEditDocument,
  kind: 'audio' | 'video',
  duration: number,
  { time, row, before }: MediaPlacement,
): MediaPlacement {
  const main = doc.clips.filter(isMainClip)
  const end = editDuration(doc)
  if (
    kind === 'video' &&
    (row === 'video' || (!before && (!main.length || (!row && time === end))))
  ) {
    if (!doc.freeMain) {
      const next = main.find((c) => time < c.start + clipDuration(c) / 2)
      return { time: next?.start ?? end, row: 'video' }
    }
    if (
      !main.some((c) => time < c.start + clipDuration(c) - 1e-6 && c.start < time + duration - 1e-6)
    )
      return { time, row: 'video' }
  }
  const candidates = doc.clips.filter((c) => !isMainClip(c) && c.kind === kind)
  const available = new Set(candidates.map(trackId))
  for (const c of candidates)
    if (time < c.start + clipDuration(c) - 1e-6 && c.start < time + duration - 1e-6)
      available.delete(trackId(c))
  // 行内投放先尝试其他空闲同类轨道，只有明确命中轨道间隙才跳过复用。
  if (before && (!row || !available.size)) return { time, before }
  return {
    time,
    row: row && available.has(row) ? row : available.values().next().value,
  }
}

export function insertMedia(doc: VideoEditDocument, clip: MediaClip, target?: MediaPlacement) {
  const clips = [...doc.clips]
  if (!target) {
    if (clip.kind === 'video') clip = { ...clip, start: editDuration(doc) }
    clips.push(clip)
  } else {
    const { time, row, before } = mediaPlacement(doc, clip.kind, clipDuration(clip), target)
    if (row === 'video') {
      const index = clips.findIndex((c) => isMainClip(c) && c.start >= time)
      clips.splice(index < 0 ? clips.length : index, 0, {
        ...clip,
        start: time,
      })
    } else {
      clips.push({
        ...clip,
        start: time,
        trackId: row ?? clip.id,
        ...(clip.kind === 'video' && { overlay: true }),
      })
      if (before) return placeTracks({ ...doc, clips }, [clip.id], before)
    }
  }
  return { ...doc, clips }
}
