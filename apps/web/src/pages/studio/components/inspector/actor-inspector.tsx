import { useStore } from 'zustand'
import { Plus, Spline, Trash2 } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Select } from '@opengencanvas/ui/components/ui/input'
import { StudioNumber, StudioVectorField } from '@/pages/studio/components/fields'
import { sampleActorTrack } from '@/pages/studio/scene/choreography'
import type { StudioSession } from '@/pages/studio/store/studio-session'
import type { StudioActorTrack, StudioTreeItem } from '@/types/studio'

export function StudioActorInspector({
  session,
  item,
  onDraw,
}: {
  session: StudioSession
  item: StudioTreeItem
  onDraw: () => void
}) {
  const document = useStore(session.store, (s) => s.document)
  const time = useStore(session.store, (s) => s.time)
  const track = document.actorTracks?.find((entry) => entry.actorId === item.id)
  const update = (change: (track: StudioActorTrack) => StudioActorTrack) =>
    session.edit((doc) => ({
      ...doc,
      actorTracks: doc.actorTracks?.map((entry) =>
        entry.id === track?.id ? change(entry) : entry,
      ),
    }))
  return (
    <fieldset className="space-y-3 border-t border-line pt-4">
      <legend className="pt-4 text-contrast/65">排戏</legend>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={onDraw}>
          <Spline className="size-3.5" />
          画走位
        </Button>
        {!track && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              session.edit((doc) => ({
                ...doc,
                actorTracks: [
                  ...(doc.actorTracks ?? []),
                  {
                    id: crypto.randomUUID(),
                    actorId: item.id,
                    name: item.name,
                    faceMovement: true,
                    keys: [
                      { time: 0, position: item.position, yaw: item.rotation[1] },
                      {
                        time: doc.duration,
                        position: [item.position[0], item.position[1], item.position[2] + 3],
                        yaw: item.rotation[1],
                      },
                    ],
                  },
                ],
              }))
            }
          >
            添加走位
          </Button>
        )}
        {track && (
          <IconButton
            aria-label="删除走位"
            onClick={() =>
              session.edit((doc) => ({
                ...doc,
                actorTracks: doc.actorTracks?.filter((entry) => entry.id !== track.id),
              }))
            }
          >
            <Trash2 />
          </IconButton>
        )}
      </div>
      {track && (
        <>
          <label className="flex items-center justify-between text-contrast/55 light:text-muted-foreground">
            朝向
            <Select
              aria-label="人物朝向"
              value={track.faceMovement ? 'movement' : 'keys'}
              className="h-8 w-40 bg-contrast/5 p-1"
              onChange={(event) =>
                update((entry) => ({
                  ...entry,
                  faceMovement: event.currentTarget.value === 'movement',
                }))
              }
            >
              <option value="movement">沿走位</option>
              <option value="keys">关键点角度</option>
            </Select>
          </label>
          {track.keys.map((key, index) => (
            <details
              key={index}
              className="rounded border border-line p-2"
              open={Math.abs(key.time - time) < 0.01 || undefined}
            >
              <summary className="cursor-pointer text-contrast/70">
                {index + 1} · {Number(key.time.toFixed(2))} s
              </summary>
              <div className="mt-3 space-y-3">
                <StudioNumber
                  label="到达时间"
                  value={key.time}
                  min={index ? track.keys[index - 1].time + 0.01 : 0}
                  max={
                    track.keys[index + 1]?.time !== undefined
                      ? track.keys[index + 1].time - 0.01
                      : document.duration
                  }
                  onChange={(value) =>
                    update((entry) => ({
                      ...entry,
                      keys: entry.keys.map((k, i) => (i === index ? { ...k, time: value } : k)),
                    }))
                  }
                />
                <StudioVectorField
                  label="站位"
                  value={key.position}
                  onChange={(position) =>
                    update((entry) => ({
                      ...entry,
                      keys: entry.keys.map((k, i) => (i === index ? { ...k, position } : k)),
                    }))
                  }
                />
                {!track.faceMovement && (
                  <StudioNumber
                    label="朝向角度"
                    value={(key.yaw * 180) / Math.PI}
                    onChange={(yaw) =>
                      update((entry) => ({
                        ...entry,
                        keys: entry.keys.map((k, i) =>
                          i === index ? { ...k, yaw: (yaw * Math.PI) / 180 } : k,
                        ),
                      }))
                    }
                  />
                )}
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => session.store.setState({ time: key.time, playing: false })}
                  >
                    定位
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={
                      track.keys.length >= 128 ||
                      (track.keys[index + 1]?.time ?? document.duration) - key.time < 0.02
                    }
                    onClick={() =>
                      update((entry) => ({
                        ...entry,
                        keys: [
                          ...entry.keys.slice(0, index + 1),
                          {
                            ...key,
                            time:
                              (key.time + (entry.keys[index + 1]?.time ?? document.duration)) / 2,
                          },
                          ...entry.keys.slice(index + 1),
                        ],
                      }))
                    }
                  >
                    停留
                  </Button>
                  <IconButton
                    aria-label={`删除走位点 ${index + 1}`}
                    disabled={track.keys.length <= 2}
                    onClick={() =>
                      update((entry) => ({
                        ...entry,
                        keys: entry.keys.filter((_, i) => i !== index),
                      }))
                    }
                  >
                    <Trash2 />
                  </IconButton>
                </div>
              </div>
            </details>
          ))}
          <Button
            size="sm"
            variant="ghost"
            disabled={
              track.keys.length >= 128 || track.keys.some((key) => Math.abs(key.time - time) < 0.01)
            }
            onClick={() =>
              update((entry) => ({
                ...entry,
                keys: [...entry.keys, { time, ...sampleActorTrack(entry, time) }].sort(
                  (a, b) => a.time - b.time,
                ),
              }))
            }
          >
            <Plus className="size-3.5" />
            当前帧加点
          </Button>
        </>
      )}
    </fieldset>
  )
}
