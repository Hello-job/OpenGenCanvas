import type { DragEvent } from 'react'
import { createPortal } from 'react-dom'
import { measureTrackGaps } from '@/components/video-editor/components/timeline/timeline-track-drop'
import { mediaPlacement } from '@/components/video-editor/utils/media-placement'
import { clipDuration, snapTime } from '@/components/video-editor/utils/timeline'
import type { VideoEditDocument } from '@/components/video-editor/types'
import type { CanvasMediaItem } from './video-editor-canvas-media'

export function timelineMediaDrop(
  event: DragEvent,
  source: CanvasMediaItem | null,
  doc: VideoEditDocument,
  playhead: number,
) {
  if (!source || !(event.target instanceof Element)) return
  const timeline = event.target.closest<HTMLElement>('[data-edit-timeline]')
  const grid = timeline?.querySelector<HTMLElement>('[data-edit-track-grid]')
  const main = grid?.querySelector<HTMLElement>('[data-edit-track="video"]')
  if (!timeline || !grid || !main) return
  const zoom = Number(timeline.dataset.editZoom)
  const box = grid.getBoundingClientRect()
  const origin = main.getBoundingClientRect().left
  const x = event.clientX - origin
  if (x < 0 || event.clientX < timeline.getBoundingClientRect().left + 92) return
  let time = x / zoom
  if (timeline.dataset.editSnap === 'true')
    time = snapTime(
      time,
      [0, playhead, ...doc.clips.flatMap((c) => [c.start, c.start + clipDuration(c)])],
      8 / zoom,
    )
  const audio = source.kind === 'audio'
  const { rows, middle, before } = measureTrackGaps(timeline, audio)(event.clientY)
  const target = { time, row: middle?.id, before }
  const known = doc.clips.find((c) => c.kind !== 'text' && c.source.url === source.url)
  const fallback = source.kind === 'image' ? 3 : 5
  const duration = known && known.kind !== 'text' ? known.source.duration : fallback
  const placement = mediaPlacement(doc, audio ? 'audio' : 'video', duration, target)

  const rect = rows.find((r) => r.id === placement.row)?.bounds
  const seam = rows.find((r) => r.id === placement.before)?.bounds.top
  const top =
    rect?.top ?? (seam ?? rows.at(-1)?.bounds.bottom ?? main.getBoundingClientRect().bottom) - 4
  return {
    target,
    preview: createPortal(
      <div
        aria-hidden
        data-edit-media-placement
        className="pointer-events-none absolute z-[8] overflow-hidden rounded-control border border-primary bg-primary/25 px-2 text-xs text-foreground"
        style={{
          left: origin - box.left + placement.time * zoom,
          top: top - box.top,
          width: Math.max(4, duration * zoom),
          height: rect?.height ?? 24,
        }}
      >
        <span className="block truncate">{source.label}</span>
      </div>,
      grid,
    ),
  }
}
