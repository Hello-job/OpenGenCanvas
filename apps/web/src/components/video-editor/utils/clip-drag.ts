import type { EditClip, VideoEditDocument } from '../types'
import { clipDuration, isMainClip, trackId } from './clip-timing'
import { moveTimelineClips, sameTrackKind } from './move-timeline-clips'
import { linkedTrackCollision, type LinkedTracks } from './linked-tracks'
import { normalizeEdit } from './timeline'

export function snapClipDelta(
  edges: number[],
  points: number[],
  delta: number,
  threshold: number,
  minDelta: number,
) {
  let offset = Math.max(minDelta, delta)
  let guide: number | undefined
  let distance = threshold
  for (const edge of edges) {
    for (const point of points) {
      const candidate = point - edge
      const error = Math.abs(candidate - delta)
      if (candidate < minDelta || error > distance || (guide !== undefined && error === distance))
        continue
      distance = error
      offset = candidate
      guide = point
    }
  }
  return { offset, guide }
}

export function prepareClipMove(doc: VideoEditDocument, group: EditClip[], linked?: LinkedTracks) {
  const ids = group.map((c) => c.id)
  const selected = new Set(ids)
  const remaining = doc.clips.filter((c) => !selected.has(c.id))
  const main = remaining.filter(isMainClip)
  const midpoints = main.map((c) => c.start + clipDuration(c) / 2)
  const sources = new Set(group.map(trackId))
  const minDelta = -Math.min(...group.map((c) => c.start))
  const intervals = new Map<string, { clip: EditClip; end: number }[]>()
  for (const item of remaining) {
    const key = trackId(item)
    const row = intervals.get(key) ?? []
    row.push({ clip: item, end: item.start + clipDuration(item) })
    intervals.set(key, row)
  }
  for (const row of intervals.values()) {
    row.sort((a, b) => a.clip.start - b.clip.start)
    // 前缀最远终点也适用于已有重叠的工程。
    for (let i = 1; i < row.length; i++) row[i].end = Math.max(row[i].end, row[i - 1].end)
  }
  const canPlace = (delta: number, destination?: string) => {
    if (destination) {
      if (sources.size !== 1) return false
      const target = intervals.get(destination)?.[0].clip
      if (target && !sameTrackKind(group[0], target)) return false
    }
    return group.every((c) => {
      const id = destination ?? trackId(c)
      const row = intervals.get(id)
      if (!row || (id === 'video' && !doc.freeMain)) return true
      const start = c.start + delta
      const end = start + clipDuration(c)
      let low = 0,
        high = row.length
      while (low < high) {
        const mid = (low + high) >>> 1
        if (row[mid].clip.start < end - 1e-6) low = mid + 1
        else high = mid
      }
      return !low || row[low - 1].end <= start + 1e-6
    })
  }

  // 指针在同一个插入区间移动时，只更新浮层，复用已排好的时间线。
  let cached:
    | {
        index: number
        next: VideoEditDocument
        starts: Map<string, number>
        allowed: boolean
      }
    | undefined
  const reorder = (pointerTime: number) => {
    let index = 0,
      high = midpoints.length
    while (index < high) {
      const mid = (index + high) >>> 1
      if (pointerTime >= midpoints[mid]) index = mid + 1
      else high = mid
    }
    if (cached?.index === index) return cached
    const next = moveTimelineClips(doc, ids, 0, 'video', {
      before: main[index]?.id,
    })
    const layout = normalizeEdit(next, linked ? { previous: doc, linked } : undefined)
    const starts = new Map(
      [...layout.clips, ...(layout.colorClips ?? [])].map((c) => [c.id, c.start]),
    )
    const changed = group.some((c) => !isMainClip(c) || starts.get(c.id) !== c.start)
    cached = {
      index,
      next: changed ? next : doc,
      starts,
      allowed: !linked || !linkedTrackCollision(next, layout),
    }
    return cached
  }
  return {
    ids,
    group,
    selected,
    minDelta,
    canPlace,
    reorder,
    sources,
    remaining,
  }
}
