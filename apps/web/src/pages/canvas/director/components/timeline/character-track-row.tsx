import { UserRound } from 'lucide-react'
import { useRef, type PointerEvent as ReactPointerEvent } from 'react'

import type { DirectorSceneObject } from '@/types/director'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import {
  DIRECTOR_MIN_CHARACTER_CLIP_DURATION,
  getDirectorCharacterMotionRange,
} from '@/pages/canvas/director/utils/character-motion-timeline'
import {
  getCharacterRouteTiming,
  normalizeCharacterMotionPath,
} from '@/pages/canvas/director/utils/character-route'
import { snapDirectorTimelineTime } from '@/pages/canvas/director/utils/camera-motion-timeline'
import { cn } from '@opengencanvas/ui/lib/utils'

type DragState = {
  mode: 'move' | 'left' | 'right'
  x: number
  start: number
  duration: number
}

type DirectorCharacterTimelineTrackRowProps = {
  character: DirectorSceneObject
  pixelsPerSecond: number
  width: number
  timelineDuration: number
}

export function DirectorCharacterTimelineTrackRow({
  character,
  pixelsPerSecond,
  width,
  timelineDuration,
}: DirectorCharacterTimelineTrackRowProps) {
  const selectedRoutePointId = useDirectorDeskSessionStore((state) => state.selectedRoutePointId)
  const selectedCharacterPathId = useDirectorDeskSessionStore(
    (state) => state.selectedCharacterPathId,
  )
  const setSelectedObjectId = useDirectorDeskSessionStore((state) => state.setSelectedObjectId)
  const selectRoutePoint = useDirectorDeskSessionStore((state) => state.selectRoutePoint)
  const selectCharacterPath = useDirectorDeskSessionStore((state) => state.selectCharacterPath)
  const setProgress = useDirectorDeskSessionStore((state) => state.setMotionProgress)
  const setPlaying = useDirectorDeskSessionStore((state) => state.setMotionPlaying)
  const updateMotionPath = useDirectorDeskSessionStore((state) => state.updateCharacterMotionPath)
  const fallbackDuration = useDirectorDeskSessionStore(
    (state) => state.project?.timelineDuration ?? 6,
  )
  const dragRef = useRef<DragState | null>(null)
  const path = normalizeCharacterMotionPath(character.motionPath, character)
  const range = getDirectorCharacterMotionRange(path, fallbackDuration)
  const timing = getCharacterRouteTiming(path, range.duration)
  const selected = selectedCharacterPathId === character.id

  const seekToTime = (time: number) => {
    if (timelineDuration <= 0) return
    setProgress(Math.min(1, Math.max(0, time / timelineDuration)))
  }

  const beginDrag = (event: ReactPointerEvent<HTMLDivElement>, mode: DragState['mode']) => {
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      mode,
      x: event.clientX,
      start: range.start,
      duration: range.duration,
    }
    selectCharacterPath(character.id)
    setPlaying(false)
  }

  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    const currentProject = useDirectorDeskSessionStore.getState().project
    if (!drag || !currentProject) return
    const delta = (event.clientX - drag.x) / pixelsPerSecond
    if (drag.mode === 'move') {
      updateMotionPath(character.id, {
        start: snapDirectorTimelineTime(
          Math.max(0, drag.start + delta),
          currentProject,
          character.id,
        ),
        duration: drag.duration,
      })
      return
    }
    if (drag.mode === 'left') {
      const end = drag.start + drag.duration
      const start = Math.min(
        end - DIRECTOR_MIN_CHARACTER_CLIP_DURATION,
        snapDirectorTimelineTime(
          Math.min(end - DIRECTOR_MIN_CHARACTER_CLIP_DURATION, Math.max(0, drag.start + delta)),
          currentProject,
          character.id,
        ),
      )
      updateMotionPath(character.id, {
        start,
        duration: end - start,
      })
      return
    }
    const end = snapDirectorTimelineTime(
      Math.max(
        drag.start + DIRECTOR_MIN_CHARACTER_CLIP_DURATION,
        drag.start + drag.duration + delta,
      ),
      currentProject,
      character.id,
    )
    updateMotionPath(character.id, {
      start: drag.start,
      duration: Math.max(DIRECTOR_MIN_CHARACTER_CLIP_DURATION, end - drag.start),
    })
  }

  return (
    <div className="flex h-11 border-b border-line">
      <button
        type="button"
        className={cn(
          'sticky left-0 z-20 flex w-40 shrink-0 items-center gap-2 border-r border-border bg-panel px-3 text-left text-sm text-contrast/65',
          selected && 'bg-emerald-400/10 text-contrast/70',
        )}
        onClick={() => setSelectedObjectId(character.id)}
      >
        <UserRound className="size-3.5 shrink-0 text-contrast/70" />
        <span className="truncate">{character.name}</span>
      </button>
      <div
        className="relative bg-background"
        style={{ width }}
        onPointerDown={(event) => {
          if (timelineDuration <= 0 || event.target !== event.currentTarget) {
            return
          }
          const rect = event.currentTarget.getBoundingClientRect()
          seekToTime(Math.max(0, (event.clientX - rect.left) / pixelsPerSecond))
        }}
      >
        <div
          role="button"
          tabIndex={0}
          data-director-character-path="true"
          aria-label={`${character.name}移动，开始 ${range.start.toFixed(1)} 秒，时长 ${range.duration.toFixed(1)} 秒`}
          className={cn(
            'absolute top-1 h-9 overflow-hidden rounded-md border bg-emerald-400/18 text-sm text-contrast/70 shadow-sm outline-none select-none',
            selected
              ? 'border-emerald-300 ring-2 ring-emerald-300/20'
              : 'border-emerald-400/40 hover:border-emerald-300/75',
          )}
          style={{
            left: range.start * pixelsPerSecond,
            width: Math.max(20, range.duration * pixelsPerSecond),
          }}
          onPointerDown={(event) => beginDrag(event, 'move')}
          onPointerMove={moveDrag}
          onPointerUp={() => {
            dragRef.current = null
          }}
          onPointerCancel={() => {
            dragRef.current = null
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              selectCharacterPath(character.id)
            }
          }}
        >
          <div
            className="absolute inset-y-0 left-0 z-20 w-2 cursor-ew-resize bg-emerald-200/10 hover:bg-emerald-100/30"
            onPointerDown={(event) => beginDrag(event, 'left')}
          />
          <span className="pointer-events-none flex h-full items-center truncate px-3 font-medium">
            移动 {range.duration.toFixed(1)}s
          </span>
          {path.keyframes.map((point, index) => {
            const pointTime = timing.arrivals[index] ?? point.time * range.duration
            return (
              <button
                key={point.id}
                type="button"
                aria-label={`${character.name}路线点 ${index + 1}`}
                className="absolute bottom-1 z-30 -translate-x-1/2 p-1"
                style={{ left: `${(pointTime / range.duration) * 100}%` }}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation()
                  selectCharacterPath(character.id)
                  selectRoutePoint(point.id)
                  seekToTime(range.start + pointTime)
                }}
              >
                <span
                  className={cn(
                    'block size-2 rotate-45 border border-emerald-100/80 bg-background',
                    selectedRoutePointId === point.id && 'border-white bg-emerald-300',
                  )}
                />
              </button>
            )
          })}
          <div
            className="absolute inset-y-0 right-0 z-20 w-2 cursor-ew-resize bg-emerald-200/10 hover:bg-emerald-100/30"
            onPointerDown={(event) => beginDrag(event, 'right')}
          />
        </div>
      </div>
    </div>
  )
}
