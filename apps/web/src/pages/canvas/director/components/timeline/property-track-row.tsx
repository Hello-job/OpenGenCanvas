import { Diamond } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import type { DirectorSceneObject } from '@/types/director'
import { useDirectorDeskSessionStore as session } from '@/pages/canvas/director/store/director-session'

export function DirectorPropertyTrackRow({
  object,
  width,
  duration,
  pixelsPerSecond,
}: {
  object: DirectorSceneObject
  width: number
  duration: number
  pixelsPerSecond: number
}) {
  const times = Array.from(
    new Set(Object.values(object.animation ?? {}).flatMap((keys) => keys.map((key) => key.time))),
  ).sort((a, b) => a - b)
  return (
    <div className="flex h-11 border-b border-line">
      <Button
        variant="ghost"
        size="sm"
        className="sticky left-0 z-20 h-full w-40 shrink-0 justify-start gap-2 rounded-none border-r border-border bg-panel px-3"
        onClick={() => session.getState().setSelectedObjectId(object.id)}
      >
        <Diamond className="size-3.5" />
        <span className="truncate">{object.name}</span>
      </Button>
      <div className="relative" style={{ width }}>
        {times.map((time) => (
          <Button
            key={time}
            variant="ghost"
            size="icon"
            aria-label={object.name + ' ' + time + ' 秒关键帧'}
            title={time + ' 秒'}
            style={{ left: time * pixelsPerSecond }}
            className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
            onClick={() => {
              session.getState().setSelectedObjectId(object.id)
              session.getState().setMotionProgress(duration ? time / duration : 0)
            }}
          >
            <Diamond className="size-3.5 fill-current" />
          </Button>
        ))}
      </div>
    </div>
  )
}
