import { trackId } from '../../utils/clip-timing'
import { sameTrackKind, type TrackInsertion } from '../../utils/move-timeline-clips'
import type { prepareClipMove } from '../../utils/clip-drag'

export const endOfAudioTracks = 'end-of-audio'

// 所有可见行都可以命中。跨类型拖动取目标行的上、下半区，映射到最近的合法插入缝。
export function measureTrackGaps(timeline: Element, audio: boolean) {
  const scrollTop = timeline.scrollTop
  const rows = Array.from(timeline.querySelectorAll<HTMLElement>('[data-edit-track]'))
    .filter((row) => (row.dataset.editTrackKind === 'audio') === audio)
    .map((row) => ({
      id: row.dataset.editTrack!,
      kind: row.dataset.editTrackKind,
      bounds: row.getBoundingClientRect(),
    }))
  return (clientY: number) => {
    const y = clientY + timeline.scrollTop - scrollTop
    const middle = rows.find((row) => y >= row.bounds.top + 6 && y <= row.bounds.bottom - 6)
    const index = rows.findIndex(
      (row) => row.id === 'video' || y < row.bounds.top + row.bounds.height / 2,
    )
    const at = index === -1 ? rows.length : index
    return { rows, at, middle, before: rows[at]?.id ?? endOfAudioTracks }
  }
}

export function measureTrackSlots(
  timeline: Element,
  { group, sources, remaining, canPlace }: ReturnType<typeof prepareClipMove>,
) {
  const first = group[0]
  const locate = measureTrackGaps(timeline, first.kind === 'audio')
  const available = new Set(remaining.map(trackId))
  const compatible = group.every((clip) => sameTrackKind(clip, first))
  return (
    delta: number,
    clientY: number,
    insertOnly = false,
  ): { row?: string } | { insertion: TrackInsertion } | undefined => {
    if (!compatible) return
    const { rows, at, middle, before } = locate(clientY)
    if (!insertOnly && middle) {
      if (sources.has(middle.id) && canPlace(delta)) return { row: undefined }
      if (
        !sources.has(middle.id) &&
        middle.kind === first.kind &&
        sources.size === 1 &&
        canPlace(delta, middle.id)
      )
        return { row: middle.id }
    }
    // 整行拖向自己的上边界时只改变时间，避免额外写入一份相同的行序。
    if (sources.size === 1 && sources.has(before) && before !== 'video' && !available.has(before))
      return { row: undefined }
    const beforeTrack = rows
      .slice(at)
      .find((row) => row.kind === first.kind && row.id !== 'video' && available.has(row.id))?.id
    return {
      insertion: {
        before,
        beforeTrack,
        ...(first.kind === 'text' && {
          colorTracksAbove: rows.slice(0, at).filter((row) => row.kind === 'color').length,
        }),
      },
    }
  }
}
