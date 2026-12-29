import {
  Box,
  ChevronDown,
  ChevronUp,
  Filter,
  ListVideo,
  Minus,
  Pause,
  Play,
  Plus,
  Repeat2,
  Trash2,
} from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { DirectorPropertyTrackRow } from '@/pages/canvas/director/components/timeline/property-track-row'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { DirectorCharacterTimelineTrackRow } from '@/pages/canvas/director/components/timeline/character-track-row'
import { DirectorTimelineResizeHandle } from '@/pages/canvas/director/components/timeline/resize-handle'
import { DirectorTimelineRuler } from '@/pages/canvas/director/components/timeline/ruler'
import { DirectorTimeInput } from '@/pages/canvas/director/components/timeline/time-input'
import { DirectorTimelineTrackRow } from '@/pages/canvas/director/components/timeline/track-row'
import { useDirectorDeskSessionStore as session } from '@/pages/canvas/director/store/director-session'
import {
  DIRECTOR_CAPTURE_FPS,
  getDirectorTimelineDuration,
  getDirectorTrackEnd,
} from '@/pages/canvas/director/utils/camera-motion-timeline'
import { getDirectorCharacterTimelineObjects } from '@/pages/canvas/director/utils/character-motion-timeline'

function timecode(seconds: number) {
  const hundredths = Math.round(seconds * 100)
  return `${Math.floor(hundredths / 6000)}:${String(Math.floor(hundredths / 100) % 60).padStart(2, '0')}.${String(hundredths % 100).padStart(2, '0')}`
}

function togglePlayback() {
  const s = session.getState()
  if (!s.project || s.videoExporting || !getDirectorTimelineDuration(s.project)) return
  if (!s.motionPlaying && s.motionProgress >= 1) s.setMotionProgress(0)
  s.setMotionPlaying(!s.motionPlaying)
}

export function DirectorTimelinePanel() {
  const project = session((s) => s.project)
  const open = session((s) => s.timelineOpen)
  const playing = session((s) => s.motionPlaying)
  const progress = session((s) => s.motionProgress)
  const looping = session((s) => s.motionLoop)
  const exporting = session((s) => s.videoExporting)
  const editable = session((s) => s.editable)
  const selectedClipId = session((s) => s.selectedTimelineClipId)
  const selectedPathId = session((s) => s.selectedCharacterPathId)
  const [pixelsPerSecond, setPixelsPerSecond] = useState(60)
  const [hideEmpty, setHideEmpty] = useState(true)
  const [frameUnits, setFrameUnits] = useState(false)
  const [height, setHeight] = useState(200)
  const section = useRef<HTMLElement>(null)
  const panelId = useId()
  const active = project !== null
  useEffect(() => {
    if (!active) return
    const desk = section.current?.closest('[data-director-desk-root]')
    if (!desk) return
    const onKeyDown = (event: Event) => {
      if (
        !(event instanceof KeyboardEvent) ||
        event.code !== 'Space' ||
        event.repeat ||
        event.defaultPrevented ||
        event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        !(event.target instanceof HTMLElement)
      )
        return
      if (
        event.target.closest(
          'button, input, textarea, select, [contenteditable=true], [role=button], [role=slider], [role=menu], [data-director-chat]',
        )
      )
        return
      event.preventDefault()
      togglePlayback()
    }
    desk.addEventListener('keydown', onKeyDown)
    return () => desk.removeEventListener('keydown', onKeyDown)
  }, [active])

  if (!project) return null
  const duration = getDirectorTimelineDuration(project)
  const fps = project.timelineFps ?? DIRECTOR_CAPTURE_FPS
  const now = progress * duration
  const seconds = Math.max(10, Math.ceil(duration) + 2)
  const width = seconds * pixelsPerSecond
  const cameraTracks = (project.cameraTimeline?.tracks ?? []).filter(
    (t) => !hideEmpty || t.clips.length,
  )
  const characterTracks = getDirectorCharacterTimelineObjects(project.objects)
  const animatedObjects = project.objects.filter((o) => Object.keys(o.animation ?? {}).length)
  const emptyObjects = hideEmpty
    ? []
    : project.objects.filter(
        (object) =>
          !animatedObjects.some((o) => o.id === object.id) &&
          !characterTracks.some((c) => c.id === object.id) &&
          !(object.id === project.activeCameraId && cameraTracks.some((t) => t.clips.length)),
      )
  const canEdit = editable && !exporting
  return (
    <section
      ref={section}
      aria-label="时间轴"
      className="relative flex min-w-0 shrink-0 flex-col border-t border-border bg-panel text-sm text-contrast"
      style={open ? { height, maxHeight: '65dvh' } : undefined}
    >
      {open && (
        <DirectorTimelineResizeHandle height={height} setHeight={setHeight} panelId={panelId} />
      )}
      <div className="flex h-[43px] shrink-0 [scrollbar-width:none] items-center gap-1 overflow-x-auto px-2 whitespace-nowrap sm:gap-2 [&_button]:shrink-0">
        <Button
          variant="ghost"
          size="sm"
          className="gap-1 px-2"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => session.getState().setTimelineOpen(!open)}
        >
          <ListVideo />
          时间轴{open ? <ChevronDown /> : <ChevronUp />}
        </Button>
        <span aria-hidden className="h-4 w-px shrink-0 bg-border" />
        <IconButton
          aria-label={playing ? '暂停时间轴' : '播放时间轴'}
          disabled={!duration || exporting}
          className="size-8"
          onClick={togglePlayback}
        >
          {playing ? <Pause /> : <Play />}
        </IconButton>
        <IconButton
          aria-label="循环播放"
          aria-pressed={looping}
          className="size-8 aria-pressed:bg-accent"
          disabled={exporting}
          onClick={() => session.setState({ motionLoop: !looping })}
        >
          <Repeat2 />
        </IconButton>
        <IconButton
          aria-label="隐藏无动画对象轨道"
          aria-pressed={hideEmpty}
          className="size-8 aria-pressed:bg-accent"
          onClick={() => setHideEmpty(!hideEmpty)}
        >
          <Filter />
        </IconButton>
        <DirectorTimeInput
          label={frameUnits ? '当前位置（帧）' : '当前位置（秒）'}
          integral={frameUnits}
          value={frameUnits ? Math.round(now * fps) : now}
          min={0}
          max={frameUnits ? Math.floor(duration * fps) : duration}
          disabled={!duration || exporting}
          onCommit={(value) =>
            session.getState().setMotionProgress(value / (frameUnits ? fps : 1) / duration)
          }
        />
        <span className="shrink-0 text-muted-foreground tabular-nums">
          {timecode(now)} · {Math.round(now * fps)} 帧 / {timecode(duration)}
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-1.5 pl-3">
          <span className="text-muted-foreground">总时长</span>
          <DirectorTimeInput
            label="总时长（秒）"
            value={duration}
            min={1}
            max={600}
            disabled={!canEdit}
            onCommit={(value) =>
              session
                .getState()
                .setTimelineDuration(
                  Math.max(value, getDirectorTrackEnd({ ...project, timelineDuration: value })),
                )
            }
          />
          <Select
            disabled={!canEdit}
            value={String(fps)}
            onValueChange={(v) =>
              session
                .getState()
                .setTimelineFps(Number(v) as NonNullable<typeof project.timelineFps>)
            }
          >
            <SelectTrigger aria-label="时间轴帧率" className="h-8 w-24">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[24, 25, 30, 60, 120].map((rate) => (
                <SelectItem key={rate} value={String(rate)}>
                  {`${rate} fps`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant="ghost"
            aria-label="切换时间或帧"
            aria-pressed={frameUnits}
            onClick={() => setFrameUnits(!frameUnits)}
          >
            {frameUnits ? '帧' : '时间'}
          </Button>
          <IconButton
            className="size-8"
            aria-label="缩小时间线"
            disabled={pixelsPerSecond <= 12}
            onClick={() => setPixelsPerSecond((v) => Math.max(12, v - 12))}
          >
            <Minus />
          </IconButton>
          <input
            aria-label="时间轴缩放"
            type="range"
            min={12}
            max={240}
            step={12}
            value={pixelsPerSecond}
            onChange={(e) => setPixelsPerSecond(Number(e.target.value))}
            className="h-8 w-16 cursor-pointer accent-primary"
          />
          <IconButton
            className="size-8"
            aria-label="放大时间线"
            disabled={pixelsPerSecond >= 240}
            onClick={() => setPixelsPerSecond((v) => Math.min(240, v + 12))}
          >
            <Plus />
          </IconButton>
        </div>
      </div>
      {open && (
        <div id={panelId} className="relative min-h-0 flex-1 overflow-auto border-t border-line">
          <div className="flex min-w-max">
            <div className="sticky left-0 z-30 flex h-8 w-40 shrink-0 items-center justify-end border-r border-b border-border bg-panel px-1">
              <IconButton
                className="size-8"
                aria-label="添加路径"
                disabled={!canEdit}
                onClick={() => session.getState().setCameraPathPickerOpen(true)}
              >
                <Plus />
              </IconButton>
              {(selectedClipId || selectedPathId) && (
                <IconButton
                  className="size-8"
                  aria-label={selectedPathId ? '删除角色路径' : '删除运镜片段'}
                  disabled={!canEdit}
                  onClick={() => {
                    if (selectedPathId) session.getState().removeCharacterMotionPath(selectedPathId)
                    else if (selectedClipId) session.getState().removeTimelineClip(selectedClipId)
                  }}
                >
                  <Trash2 />
                </IconButton>
              )}
            </div>
            <DirectorTimelineRuler
              duration={duration}
              pixelsPerSecond={pixelsPerSecond}
              seconds={seconds}
              fps={fps}
              frames={frameUnits}
              disabled={!duration || exporting}
            />
          </div>
          <div
            inert={exporting || undefined}
            className="relative min-h-[calc(100%-32px)] min-w-max"
          >
            {cameraTracks.map((track) => (
              <DirectorTimelineTrackRow
                key={track.id}
                track={track}
                pixelsPerSecond={pixelsPerSecond}
                width={width}
                duration={duration}
              />
            ))}
            {characterTracks.map((character) => (
              <DirectorCharacterTimelineTrackRow
                key={character.id}
                character={character}
                pixelsPerSecond={pixelsPerSecond}
                width={width}
                timelineDuration={duration}
              />
            ))}
            {animatedObjects.map((object) => (
              <DirectorPropertyTrackRow
                key={object.id}
                object={object}
                pixelsPerSecond={pixelsPerSecond}
                duration={duration}
                width={width}
              />
            ))}
            {emptyObjects.map((object) => (
              <div
                key={object.id}
                className="flex h-11 border-b border-line"
                style={{ minWidth: width + 160 }}
              >
                <Button
                  size="sm"
                  variant="ghost"
                  className="sticky left-0 z-20 h-full w-40 justify-start gap-2 truncate rounded-none border-r border-border bg-panel px-3"
                  onClick={() => session.getState().setSelectedObjectId(object.id)}
                >
                  <Box />
                  {object.name}
                </Button>
              </div>
            ))}
            <div
              className="pointer-events-none absolute inset-y-0 z-10 w-px bg-primary"
              style={{ left: 160 + now * pixelsPerSecond }}
            />
          </div>
          {exporting && (
            <div className="absolute inset-0 z-40 cursor-progress" aria-label="正在录制运镜视频" />
          )}
        </div>
      )}
    </section>
  )
}
