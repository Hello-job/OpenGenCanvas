import { useRef, type PointerEvent as ReactPointerEvent } from 'react'

import type { DirectorCameraTimelineClip } from '@/types/director'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import {
  DIRECTOR_MIN_CLIP_DURATION,
  snapDirectorTimelineTime,
} from '@/pages/canvas/director/utils/camera-motion-timeline'
import { cn } from '@opengencanvas/ui/lib/utils'

type DragState = {
  mode: 'move' | 'left' | 'right'
  x: number
  start: number
  duration: number
}

export function DirectorTimelineClipView({
  clip,
  pixelsPerSecond,
}: {
  clip: DirectorCameraTimelineClip
  pixelsPerSecond: number
}) {
  const selected = useDirectorDeskSessionStore((state) => state.selectedTimelineClipId === clip.id)
  const selectClip = useDirectorDeskSessionStore((state) => state.selectTimelineClip)
  const updateClip = useDirectorDeskSessionStore((state) => state.updateTimelineClip)
  const dragRef = useRef<DragState | null>(null)

  const beginDrag = (event: ReactPointerEvent<HTMLDivElement>, mode: DragState['mode']) => {
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      mode,
      x: event.clientX,
      start: clip.start,
      duration: clip.duration,
    }
    selectClip(clip.id)
  }

  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    const project = useDirectorDeskSessionStore.getState().project
    if (!drag || !project) return
    const delta = (event.clientX - drag.x) / pixelsPerSecond
    if (drag.mode === 'move') {
      updateClip(clip.id, {
        start: snapDirectorTimelineTime(Math.max(0, drag.start + delta), project, clip.id),
      })
      return
    }
    if (drag.mode === 'left') {
      const end = drag.start + drag.duration
      const start = Math.min(
        end - DIRECTOR_MIN_CLIP_DURATION,
        snapDirectorTimelineTime(
          Math.min(end - DIRECTOR_MIN_CLIP_DURATION, Math.max(0, drag.start + delta)),
          project,
          clip.id,
        ),
      )
      updateClip(clip.id, { start, duration: end - start })
      return
    }
    const end = snapDirectorTimelineTime(
      Math.max(drag.start + DIRECTOR_MIN_CLIP_DURATION, drag.start + drag.duration + delta),
      project,
      clip.id,
    )
    updateClip(clip.id, {
      duration: Math.max(DIRECTOR_MIN_CLIP_DURATION, end - drag.start),
    })
  }

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${clip.name}，开始 ${clip.start.toFixed(1)} 秒，时长 ${clip.duration.toFixed(1)} 秒`}
      className={cn(
        'absolute top-1 h-9 overflow-hidden rounded-md border bg-sky-400/18 text-sm text-sky-50 shadow-sm outline-none',
        selected
          ? 'border-sky-300 ring-2 ring-sky-300/25'
          : 'border-sky-400/40 hover:border-sky-300/75',
      )}
      style={{
        left: clip.start * pixelsPerSecond,
        width: Math.max(20, clip.duration * pixelsPerSecond),
      }}
      onPointerDown={(event) => beginDrag(event, 'move')}
      onPointerMove={moveDrag}
      onPointerUp={() => {
        dragRef.current = null
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') selectClip(clip.id)
      }}
    >
      <div
        className="absolute inset-y-0 left-0 z-10 w-2 cursor-ew-resize bg-sky-200/10 hover:bg-sky-100/30"
        onPointerDown={(event) => beginDrag(event, 'left')}
      />
      <span className="pointer-events-none flex h-full items-center truncate px-3 font-medium">
        {clip.name}
      </span>
      <div
        className="absolute inset-y-0 right-0 z-10 w-2 cursor-ew-resize bg-sky-200/10 hover:bg-sky-100/30"
        onPointerDown={(event) => beginDrag(event, 'right')}
      />
    </div>
  )
}
