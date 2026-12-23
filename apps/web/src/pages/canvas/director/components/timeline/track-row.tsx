import { Video } from 'lucide-react'

import type { DirectorCameraTimelineTrack } from '@/types/director'
import { DirectorTimelineClipView } from '@/pages/canvas/director/components/timeline/clip'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'

export function DirectorTimelineTrackRow({
  track,
  pixelsPerSecond,
  width,
  duration,
}: {
  track: DirectorCameraTimelineTrack
  pixelsPerSecond: number
  width: number
  duration: number
}) {
  const setProgress = useDirectorDeskSessionStore((state) => state.setMotionProgress)
  return (
    <div className="flex h-11 border-b border-line">
      <div className="sticky left-0 z-20 flex w-40 shrink-0 items-center gap-2 border-r border-border bg-panel px-3 text-sm text-contrast/65">
        <Video className="size-3.5 text-sky-300" />
        <span className="truncate">{track.name}</span>
      </div>
      <div
        className="relative bg-background"
        style={{ width }}
        onPointerDown={(event) => {
          if (duration <= 0 || event.target !== event.currentTarget) return
          const rect = event.currentTarget.getBoundingClientRect()
          setProgress(
            Math.min(1, Math.max(0, (event.clientX - rect.left) / pixelsPerSecond / duration)),
          )
        }}
      >
        {track.clips.map((clip) => (
          <DirectorTimelineClipView key={clip.id} clip={clip} pixelsPerSecond={pixelsPerSecond} />
        ))}
      </div>
    </div>
  )
}
