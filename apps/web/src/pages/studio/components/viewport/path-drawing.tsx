import { useRef, useState } from 'react'
import { Check, X } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { cameraPath } from '@/pages/studio/scene/document'
import type { StudioRuntime } from '@/pages/studio/rendering/runtime'
import type { StudioSession } from '@/pages/studio/store/studio-session'
import type { StudioVector } from '@/types/studio'

export function StudioPathDrawing({
  session,
  runtime,
  onClose,
  actorId,
}: {
  session: StudioSession
  runtime: () => StudioRuntime | null
  onClose: () => void
  actorId?: string
}) {
  const [points, setPoints] = useState<{ world: StudioVector; screen: [number, number] }[]>([]),
    down = useRef(false)
  function append(event: React.PointerEvent<SVGSVGElement>) {
    const world = actorId
      ? runtime()?.actorGroundPoint(actorId, event.clientX, event.clientY)
      : runtime()?.groundPoint(event.clientX, event.clientY)
    if (!world) return
    const r = event.currentTarget.getBoundingClientRect()
    setPoints((old) => {
      const previous = old.at(-1)?.world
      if (
        old.length >= 128 ||
        (previous && Math.hypot(...world.map((n, i) => n - previous[i])) < 0.2)
      )
        return old
      return [
        ...old,
        {
          world,
          screen: [
            ((event.clientX - r.left) / r.width) * 1000,
            ((event.clientY - r.top) / r.height) * 1000,
          ],
        },
      ]
    })
  }
  function save() {
    if (points.length < 2) return
    if (actorId) {
      const state = session.store.getState(),
        actor = state.tree.find((item) => item.id === actorId)
      if (!actor) return
      const distances = [0]
      for (let i = 1; i < points.length; i++)
        distances.push(
          distances[i - 1] +
            Math.hypot(...points[i].world.map((v, j) => v - points[i - 1].world[j])),
        )
      const total = distances.at(-1)!
      const previous = state.document.actorTracks?.find((track) => track.actorId === actorId)
      const keys = points
        .map((point, i) => ({
          time: (distances[i] / total) * state.document.duration,
          position: point.world,
          yaw: actor.rotation[1],
        }))
        .filter(
          (key, i, all) =>
            i === 0 ||
            i === all.length - 1 ||
            (key.time - all[i - 1].time >= 0.01 && all.at(-1)!.time - key.time >= 0.01),
        )
      session.edit((doc) => ({
        ...doc,
        actorTracks: [
          ...(doc.actorTracks ?? []).filter((track) => track.actorId !== actorId),
          {
            id: previous?.id ?? crypto.randomUUID(),
            actorId,
            name: actor.name,
            faceMovement: true,
            keys,
          },
        ],
      }))
      session.store.setState({ selectedId: actorId, cameraId: null, time: 0 })
      onClose()
      return
    }
    const state = session.store.getState(),
      camera =
        state.tree.find((item) => item.id === state.selectedId && item.kind === 'camera') ??
        state.tree.find((item) => item.kind === 'camera')
    const id = camera?.id ?? session.add('camera'),
      path = cameraPath(id, points[0].world, [0, 0.8, 0], state.document.duration, 'draw')
    path.points = points.map((point) => point.world)
    session.edit((doc) => ({
      ...doc,
      paths: [...doc.paths.filter((p) => p.cameraId !== id), path],
      shots: doc.shots.length
        ? doc.shots
        : [{ id: crypto.randomUUID(), cameraId: id, start: 0, end: doc.duration }],
    }))
    session.store.setState({ selectedId: id, cameraId: 'timeline', time: 0 })
    onClose()
  }
  return (
    <div className="absolute inset-0 z-20">
      <svg
        role="img"
        aria-label={actorId ? '手绘人物走位' : '手绘相机路径'}
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        className="absolute inset-0 size-full cursor-crosshair touch-none"
        onPointerDown={(event) => {
          if (event.button !== 0) return
          event.currentTarget.setPointerCapture(event.pointerId)
          down.current = true
          setPoints([])
          append(event)
        }}
        onPointerMove={(event) => {
          if (down.current) append(event)
        }}
        onPointerUp={() => {
          down.current = false
        }}
        onPointerCancel={() => {
          down.current = false
        }}
      >
        <polyline
          points={points.map((point) => point.screen.join(',')).join(' ')}
          stroke="#eeeeee"
          fill="none"
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <div className="absolute right-3 bottom-3 flex gap-1 rounded-lg border border-border bg-surface p-1">
        <IconButton aria-label="取消路径绘制" onClick={onClose}>
          <X />
        </IconButton>
        <IconButton
          aria-label={actorId ? '保存人物走位' : '保存相机路径'}
          disabled={points.length < 2}
          onClick={save}
        >
          <Check />
        </IconButton>
      </div>
    </div>
  )
}
