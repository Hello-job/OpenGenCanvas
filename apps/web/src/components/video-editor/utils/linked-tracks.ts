import { clipDuration, isMainClip, trackId } from './clip-timing'
import { isSubtitle } from './subtitles'
import type { ColorClip, EditClip, VideoEditDocument } from '../types'

export const linkedKinds = ['overlay', 'audio', 'text', 'subtitles', 'color'] as const
export type LinkedTracks = Record<(typeof linkedKinds)[number], boolean>

export function linkedAnchor(main: EditClip[], clip: EditClip | ColorClip, linked: LinkedTracks) {
  let kind: keyof LinkedTracks = 'color'
  if ('kind' in clip) {
    if (isMainClip(clip)) return
    if (clip.kind === 'video') kind = 'overlay'
    else if (clip.kind === 'audio') kind = 'audio'
    else kind = isSubtitle(clip) ? 'subtitles' : 'text'
  }
  if (!linked[kind]) return
  return main.find((c) => clip.start >= c.start && clip.start < c.start + clipDuration(c))
}

export function followMainTrack(
  previous: VideoEditDocument,
  next: VideoEditDocument,
  linked: LinkedTracks,
) {
  const main = previous.clips.filter(isMainClip).reverse()
  const positions = new Map(next.clips.map((c) => [c.id, c.start]))
  if (main.every((c) => positions.get(c.id) === c.start)) return next
  const existing = new Map<string, EditClip | ColorClip>(
    [...previous.clips, ...(previous.colorClips ?? [])].map((c) => [c.id, c]),
  )
  const follow = <T extends EditClip | ColorClip>(clip: T): T[] => {
    const before = existing.get(clip.id)
    // 已经随框选组移动的片段和刚移出主轨的片段不再重复跟随。
    if (!before || ('kind' in before && isMainClip(before)) || clip.start !== before.start)
      return [clip]
    const anchor = linkedAnchor(main, clip, linked)
    if (!anchor) return [clip]
    const start = positions.get(anchor.id)
    if (start === undefined) return []
    return [{ ...clip, start: Math.max(0, start + clip.start - anchor.start) }]
  }
  return {
    ...next,
    clips: next.clips.flatMap(follow),
    ...(linked.color && next.colorClips ? { colorClips: next.colorClips.flatMap(follow) } : {}),
  }
}

// 只阻止联动新造成的碰撞，允许用户继续编辑旧工程原本已有的重叠。
export function linkedTrackCollision(before: VideoEditDocument, after: VideoEditDocument) {
  const starts = new Map(
    [...before.clips, ...(before.colorClips ?? [])].map((c) => [c.id, c.start]),
  )
  const rows = new Map<string, { id: string; start: number; duration: number }[]>()
  for (const clip of [...after.clips, ...(after.colorClips ?? [])]) {
    if ('kind' in clip && isMainClip(clip)) continue
    const id = 'kind' in clip ? trackId(clip) : clip.trackId
    const row = rows.get(id) ?? []
    row.push({
      id: clip.id,
      start: clip.start,
      duration: 'kind' in clip ? clipDuration(clip) : clip.duration,
    })
    rows.set(id, row)
  }
  for (const row of rows.values()) {
    if (!row.some((c) => starts.get(c.id) !== c.start)) continue
    row.sort((a, b) => a.start - b.start)
    for (let i = 1; i < row.length; i++) {
      const a = row[i - 1],
        b = row[i]
      if (a.start + a.duration <= b.start + 1e-6) continue
      const x = starts.get(a.id)!,
        y = starts.get(b.id)!
      if (x + a.duration <= y + 1e-6 || y + b.duration <= x + 1e-6) return true
    }
  }
  return false
}
