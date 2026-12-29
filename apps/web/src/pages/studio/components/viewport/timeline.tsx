import { studioMessages } from '@/i18n/messages/studio'
import { useStore } from 'zustand'
import { useState } from 'react'
import { Pause, Play, Plus, Scissors, SkipBack, Trash2 } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Select } from '@opengencanvas/ui/components/ui/input'
import type { StudioSession } from '@/pages/studio/store/studio-session'
import { StudioNumber } from '@/pages/studio/components/fields'
import { insertStudioShot, splitStudioShot, studioShotAt } from '@/pages/studio/scene/choreography'
import { cn } from '@opengencanvas/ui/lib/utils'

export function StudioTimeline({ session }: { session: StudioSession }) {
  const [zoom, setZoom] = useState(1)
  const [selectedShot, setSelectedShot] = useState<string | null>(null)
  const document = useStore(session.store, (s) => s.document),
    time = useStore(session.store, (s) => s.time),
    playing = useStore(session.store, (s) => s.playing),
    playbackRate = useStore(session.store, (s) => s.playbackRate),
    tree = useStore(session.store, (s) => s.tree),
    exporting = useStore(session.store, (s) => s.exporting || s.mode === 'conflict'),
    cameraId = useStore(session.store, (s) => s.cameraId)
  const cameras = tree.filter((item) => item.kind === 'camera')
  const activeShot = studioShotAt(document.shots, time, document.duration)
  return (
    <div className="z-20 shrink-0 border-t border-line bg-panel text-sm">
      <div className="relative flex min-h-11 items-center gap-2 px-3">
        <IconButton
          aria-label="回到开始"
          disabled={exporting}
          onClick={() => session.store.setState({ time: 0, playing: false })}
        >
          <SkipBack />
        </IconButton>
        <IconButton
          aria-label={playing ? '暂停' : '播放'}
          disabled={exporting}
          onClick={() =>
            session.store.setState({
              playing: !playing,
              ...(document.shots.length ? { cameraId: 'timeline' } : {}),
            })
          }
        >
          {playing ? <Pause /> : <Play />}
        </IconButton>
        <Select
          aria-label="播放速度"
          value={playbackRate}
          disabled={exporting}
          className="h-8 w-16 border-transparent bg-transparent p-1 text-sm text-contrast/55 light:text-muted-foreground"
          onChange={(event) =>
            session.store.setState({ playbackRate: Number(event.currentTarget.value) })
          }
        >
          {[0.25, 0.5, 1, 1.5, 2].map((rate) => (
            <option key={rate} value={rate}>
              {rate}×
            </option>
          ))}
        </Select>
        <span className="pointer-events-none absolute left-1/2 -translate-x-1/2 text-contrast/55 tabular-nums max-sm:hidden light:text-muted-foreground">
          {time.toFixed(1)} / {document.duration.toFixed(1)} s
        </span>
        <Select
          aria-label="预览机位"
          className="h-8 max-w-36 border-transparent bg-transparent p-1"
          value={cameraId ?? ''}
          onChange={(event) =>
            session.store.setState({ cameraId: event.currentTarget.value || null })
          }
        >
          <option value="">{studioMessages.orbitView}</option>
          <option value="timeline">剪辑预览</option>
          {cameras.map((camera) => (
            <option key={camera.id} value={camera.id}>
              {camera.name}
            </option>
          ))}
        </Select>
        <IconButton
          aria-label="在播放头分割镜头"
          disabled={
            exporting ||
            !activeShot ||
            time - activeShot.start < 0.01 ||
            activeShot.end - time < 0.01
          }
          onClick={() =>
            session.edit((doc) => ({ ...doc, shots: splitStudioShot(doc.shots, time) }))
          }
        >
          <Scissors />
        </IconButton>
        <input
          aria-label="时间线缩放"
          type="range"
          min={1}
          max={8}
          step={0.5}
          value={zoom}
          onChange={(event) => setZoom(Number(event.currentTarget.value))}
          className="ml-auto h-8 w-24 accent-[#ddd]"
        />
        <IconButton
          aria-label="添加镜头"
          disabled={!cameras.length || exporting || time >= document.duration - 0.01}
          onClick={() =>
            session.edit((doc) => ({
              ...doc,
              shots: insertStudioShot(doc.shots, {
                id: crypto.randomUUID(),
                cameraId: cameras.find((c) => c.id === cameraId)?.id ?? cameras[0].id,
                start: time,
                end: Math.min(doc.duration, time + 3),
              }),
            }))
          }
        >
          <Plus />
        </IconButton>
      </div>
      <div className="overflow-x-auto px-3 pb-2">
        <div className="relative h-9 min-w-full" style={{ width: `${zoom * 100}%` }}>
          <div aria-hidden="true" className="absolute inset-0 border-b border-border">
            {Array.from({ length: 51 }, (_, i) => (
              <span
                key={i}
                className={cn(
                  'absolute bottom-0 h-2 border-l border-border',
                  i % 5 === 0 && 'h-4 border-contrast/20',
                )}
                style={{ left: `${i * 2}%` }}
              >
                {i % 5 === 0 && (
                  <span
                    className={cn(
                      i === 50
                        ? 'absolute -top-5 right-1 text-sm whitespace-nowrap text-contrast/35 tabular-nums light:text-muted-foreground'
                        : 'absolute -top-5 ml-1 text-sm whitespace-nowrap text-contrast/35 tabular-nums light:text-muted-foreground',
                      i % 10 !== 0 && 'max-sm:hidden',
                    )}
                  >
                    {Number(((i / 50) * document.duration).toFixed(1))}s
                  </span>
                )}
              </span>
            ))}
            <span
              className="absolute inset-y-0 z-10 border-l border-contrast/90"
              style={{ left: `${(time / document.duration) * 100}%` }}
            >
              <span className="rounded bg-contrast/90 px-1 text-sm whitespace-nowrap text-primary-foreground tabular-nums">
                {Number(time.toFixed(2))}s
              </span>
            </span>
          </div>
          <input
            aria-label="播放位置"
            type="range"
            min={0}
            max={document.duration}
            step={0.01}
            value={time}
            disabled={exporting}
            className="absolute inset-0 z-20 h-full w-full cursor-ew-resize opacity-0 focus-visible:opacity-30"
            onChange={(event) =>
              session.store.setState({ time: Number(event.currentTarget.value), playing: false })
            }
          />
        </div>
      </div>
      {(document.actorTracks ?? []).length > 0 && (
        <div className="max-h-28 overflow-y-auto border-t border-contrast/5 px-4 py-2">
          {document.actorTracks?.map((track) => (
            <div key={track.id} className="relative h-8 rounded bg-contrast/5">
              <button
                type="button"
                className="absolute inset-0 truncate px-2 text-left text-sm text-contrast/60 light:text-muted-foreground"
                onClick={() =>
                  session.store.setState({
                    selectedId: track.actorId,
                    time: track.keys[0].time,
                    playing: false,
                  })
                }
              >
                {track.name}
              </button>
              {track.keys.map((key, i) => (
                <button
                  key={i}
                  type="button"
                  aria-label={`${track.name} 走位点 ${i + 1}`}
                  className="absolute top-0 flex size-8 -translate-x-1/2 items-center justify-center text-contrast/70"
                  style={{ left: `${(key.time / document.duration) * 100}%` }}
                  onClick={() =>
                    session.store.setState({
                      selectedId: track.actorId,
                      time: key.time,
                      playing: false,
                    })
                  }
                >
                  ◆
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      {document.shots.length > 0 && (
        <div className="max-h-44 overflow-auto border-t border-contrast/5 px-4 py-3">
          <div className="relative mb-3 flex h-8 overflow-hidden rounded-md bg-contrast/5">
            {document.shots.map((shot) => (
              <button
                key={shot.id}
                type="button"
                aria-label={`定位镜头 ${cameras.find((c) => c.id === shot.cameraId)?.name ?? ''}`}
                className="absolute top-0 h-8 overflow-hidden rounded border border-contrast/20 bg-surface-hover px-2 text-left text-sm text-contrast/80"
                style={{
                  left: `${(shot.start / document.duration) * 100}%`,
                  width: `${((shot.end - shot.start) / document.duration) * 100}%`,
                }}
                onClick={() => {
                  setSelectedShot(shot.id)
                  session.store.setState({
                    time: shot.start,
                    cameraId: 'timeline',
                    playing: false,
                  })
                }}
              >
                {cameras.find((c) => c.id === shot.cameraId)?.name ?? '机位'}
              </button>
            ))}
            <span
              className="pointer-events-none absolute inset-y-0 w-px bg-primary"
              style={{ left: `${(time / document.duration) * 100}%` }}
            />
          </div>
          {document.shots
            .filter((shot) => shot.id === (selectedShot ?? activeShot?.id))
            .map((shot) => (
              <div key={shot.id} className="mb-2 flex flex-wrap items-center gap-3">
                <Select
                  aria-label="镜头机位"
                  className="h-8 min-w-32 flex-1 bg-contrast/5 p-1"
                  value={shot.cameraId}
                  onChange={(event) =>
                    session.edit((doc) => ({
                      ...doc,
                      shots: doc.shots.map((s) =>
                        s.id === shot.id ? { ...s, cameraId: event.currentTarget.value } : s,
                      ),
                    }))
                  }
                >
                  {cameras.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
                <StudioNumber
                  label="入点"
                  value={shot.start}
                  min={0}
                  max={shot.end - 0.01}
                  onChange={(start) =>
                    session.edit((doc) => ({
                      ...doc,
                      shots: insertStudioShot(doc.shots, { ...shot, start }),
                    }))
                  }
                />
                <StudioNumber
                  label="出点"
                  value={shot.end}
                  min={shot.start + 0.01}
                  max={document.duration}
                  onChange={(end) =>
                    session.edit((doc) => ({
                      ...doc,
                      shots: insertStudioShot(doc.shots, { ...shot, end }),
                    }))
                  }
                />
                <IconButton
                  aria-label="删除镜头"
                  onClick={() =>
                    session.edit((doc) => ({
                      ...doc,
                      shots: doc.shots.filter((s) => s.id !== shot.id),
                    }))
                  }
                >
                  <Trash2 />
                </IconButton>
              </div>
            ))}
        </div>
      )}
    </div>
  )
}
