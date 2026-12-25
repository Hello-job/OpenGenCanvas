import { timelineRows, reorderTrack } from './timeline-tracks'
import { MIN_CLIP_DURATION, previewDuration, trackId } from './timeline'
import { isSubtitle } from './subtitles'
import type { EditClip, TextClip, VideoEditDocument } from '../types'

// 纯文字工程没有媒体终点，可以在最后一段之后继续追加默认的 3 秒片段。
export function textInsertEnd(doc: VideoEditDocument, time: number) {
  const end = previewDuration(doc)
  return doc.clips.every((clip) => clip.kind === 'text') ? Math.max(end, time) + 3 : end
}

export function nextTextSlot(cues: TextClip[], time: number, duration: number) {
  let start = Math.min(time, Math.max(0, duration - MIN_CLIP_DURATION))
  let end = duration
  for (const cue of cues) {
    if (cue.start + cue.duration <= start) continue
    if (cue.start - start >= MIN_CLIP_DURATION) {
      end = Math.min(end, cue.start)
      break
    }
    start = Math.max(start, cue.start + cue.duration)
  }
  return { start, end, available: end - start >= MIN_CLIP_DURATION - 1e-8 }
}

export function textTracks(doc: VideoEditDocument) {
  return timelineRows(doc).flatMap(({ id, kind, clips }) => {
    if (kind !== 'text' || isSubtitle(clips[0])) return []
    return [
      {
        id,
        clips: clips
          .filter((clip): clip is TextClip => clip.kind === 'text')
          .sort((a, b) => a.start - b.start),
      },
    ]
  })
}

export function moveTextTrack(doc: VideoEditDocument, from: string, to: string): VideoEditDocument {
  const tracks = textTracks(doc)
  const source = tracks.findIndex((item) => item.id === from)
  const target = tracks.findIndex((item) => item.id === to)
  if (source < 0 || target < 0 || source === target) return doc
  tracks.splice(target, 0, ...tracks.splice(source, 1))
  // 同步更新旧工程使用的片段顺序，混合轨道的层级由 trackOrder 保存。
  const seen = new Set<string>()
  const clips = doc.clips.flatMap<EditClip>((clip) => {
    if (clip.kind !== 'text' || isSubtitle(clip)) return [clip]
    const id = trackId(clip)
    if (seen.has(id)) return []
    seen.add(id)
    return tracks[seen.size - 1].clips
  })
  return { ...reorderTrack(doc, from, to), clips }
}
