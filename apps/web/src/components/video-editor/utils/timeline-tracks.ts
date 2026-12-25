import type { ColorClip, EditClip, MediaClip, TextClip, VideoEditDocument } from '../types'
import { trackId } from './clip-timing'
import { videoTracks } from './transition-seams'

export type TimelineRow = {
  id: string
  kind: EditClip['kind'] | 'color'
  clips: EditClip[]
  grades: ColorClip[]
}

// 自上而下记录显示顺序。主轨是画面区的底层，即使没有主轨素材也保留落点。
export function timelineRows(doc: VideoEditDocument) {
  const main: TimelineRow = {
    id: 'video',
    kind: 'video',
    clips: [],
    grades: [],
  }
  const groups = new Map<string, TimelineRow>([[main.id, main]])
  for (const clip of doc.clips) {
    const id = trackId(clip)
    const row: TimelineRow = groups.get(id) ?? {
      id,
      kind: clip.kind,
      clips: [],
      grades: [],
    }
    row.clips.push(clip)
    groups.set(id, row)
  }
  for (const grade of doc.colorClips ?? []) {
    const id = grade.trackId
    const row: TimelineRow = groups.get(id) ?? {
      id,
      kind: 'color',
      clips: [],
      grades: [],
    }
    row.grades.push(grade)
    groups.set(id, row)
  }

  // 旧工程沿用原来的调色层数和画中画顺序。新添的轨道按同样规则补入。
  const all = [...groups.values()]
  const colors = all.filter((row) => row.kind === 'color').reverse()
  const texts: TimelineRow[][] = Array.from({ length: colors.length + 1 }, () => [])
  for (const row of all) {
    if (row.kind !== 'text') continue
    const above = doc.tracks?.[row.id]?.colorTracksAbove ?? 0
    texts[Math.min(colors.length, above)].push(row)
  }
  const visual = [
    ...colors.flatMap((color, i) => [...texts[i], color]),
    ...texts[colors.length],
    ...all.filter((row) => row.kind === 'video' && row !== main).reverse(),
  ]
  const audio = all.filter((row) => row.kind === 'audio')
  if (!doc.trackOrder) return [...visual, main, ...audio]
  const rank = new Map(doc.trackOrder.map((id, i) => [id, i]))
  const compare = (a: TimelineRow, b: TimelineRow) =>
    (rank.get(a.id) ?? -1) - (rank.get(b.id) ?? -1)
  return [...visual.sort(compare), main, ...audio.sort(compare)]
}

// 旧工程仅调整音轨时，不能顺带把时间轴的显示顺序写成画面合成顺序。
function hasVisualOrder(rows: TimelineRow[], ids: string[]) {
  const ordered = new Set(ids)
  return rows.some((row) => row.kind !== 'audio' && ordered.has(row.id))
}

export function trackOrderFor(rows: TimelineRow[], ids: string[]) {
  const visual = hasVisualOrder(rows, ids)
  return rows.filter((row) => visual || row.kind === 'audio').map((row) => row.id)
}

export function placeTracks(
  doc: VideoEditDocument,
  ids: string[],
  before?: string,
): VideoEditDocument {
  const rows = timelineRows(doc)
  const moving = new Set(ids)
  if (before && moving.has(before)) return doc
  const order = rows.map((row) => row.id).filter((id) => !moving.has(id))
  const index = before ? order.indexOf(before) : -1
  order.splice(index === -1 ? order.length : index, 0, ...ids)
  const sorted = timelineRows({ ...doc, trackOrder: order })
  const trackOrder = trackOrderFor(sorted, [...(doc.trackOrder ?? []), ...ids])
  // 新片段的默认显示行可能恰好是用户选定的插入缝，仍需记住这次显式分层。
  if (
    trackOrder.length === doc.trackOrder?.length &&
    trackOrder.every((id, i) => id === doc.trackOrder?.[i])
  )
    return doc
  const result = { ...doc, trackOrder }
  if (!trackOrder.includes('video')) return result
  // 兼容按调色数组顺序读取工程的调用方。
  const grades = new Map(rows.filter((r) => r.kind === 'color').map((r) => [r.id, r.grades]))
  if (grades.size > 1)
    result.colorClips = [...trackOrder].reverse().flatMap((id) => grades.get(id) ?? [])
  return result
}

export function reorderTrack(doc: VideoEditDocument, from: string, to: string) {
  const rows = timelineRows(doc)
  const start = rows.findIndex((row) => row.id === from)
  const end = rows.findIndex((row) => row.id === to)
  if (
    start < 0 ||
    end < 0 ||
    start === end ||
    from === 'video' ||
    to === 'video' ||
    (rows[start].kind === 'audio') !== (rows[end].kind === 'audio')
  )
    return doc
  return placeTracks(doc, [from], rows[end + Number(start < end)]?.id)
}

type VisualLayer =
  | { kind: 'video'; clips: MediaClip[] }
  | { kind: 'text'; clips: TextClip[] }
  | { kind: 'color'; grades: ColorClip[] }

// 预览与成片从底向上合成。只有相邻文字轨才能共用一张透明画布。
export function visualLayers(doc: VideoEditDocument) {
  const layers: VisualLayer[] = []
  const rows = doc.trackOrder ? timelineRows(doc) : []
  if (!doc.trackOrder || !hasVisualOrder(rows, doc.trackOrder)) {
    // 原有工程先合成视频、再调色，最后按片段数组顺序画文字。旧版的行位置只影响时间轴。
    for (const clips of videoTracks(doc.clips)) layers.push({ kind: 'video', clips })
    for (const grade of doc.colorClips ?? []) {
      if (!doc.tracks?.[grade.trackId]?.hidden) layers.push({ kind: 'color', grades: [grade] })
    }
    const titles = doc.clips.filter(
      (c): c is TextClip => c.kind === 'text' && !c.hidden && !doc.tracks?.[trackId(c)]?.hidden,
    )
    if (titles.length) layers.push({ kind: 'text', clips: titles })
    return layers
  }
  for (const row of rows.reverse()) {
    if (row.kind === 'audio') continue
    if (row.kind === 'video') {
      const clips = row.clips
        .filter((c): c is MediaClip => c.kind === 'video')
        .sort((a, b) => a.start - b.start)
      if (clips.length) layers.push({ kind: 'video', clips })
    } else if (row.kind === 'color') {
      if (!doc.tracks?.[row.id]?.hidden) layers.push({ kind: 'color', grades: row.grades })
    } else {
      if (doc.tracks?.[row.id]?.hidden) continue
      const text = row.clips.filter((c): c is TextClip => c.kind === 'text' && !c.hidden)
      const previous = layers.at(-1)
      if (previous?.kind === 'text') previous.clips.push(...text)
      else if (text.length) layers.push({ kind: 'text', clips: text })
    }
  }
  return layers
}
