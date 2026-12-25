import { ColorTrackClip } from '../color/color-track-clip'
import type { ColorEditing } from '../../hooks/use-color-track'
import { useTimelineZoom, timelineScale } from '../../hooks/use-timeline-zoom'
import { useAudioTrackColors } from '../../hooks/use-audio-track-colors'
import { useClipMarquee } from '../../hooks/use-clip-marquee'
import { TrackHeightControl } from './track-height-control'
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
} from '@/components/video-editor/components/controls/context-menu'
import {
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react'
import { useFrameCallback } from '../../hooks/use-frame-callback'
import { Eye, EyeOff, Volume2, VolumeX } from 'lucide-react'
import { TimelineRuler } from './timeline-ruler'
import { ClipActionsContext, useI18n, useVideoEditorServices } from '../../video-editor-context'
import { createThumbnailCache } from './thumbnail-cache'
import {
  adjacentEditFrame,
  clipDuration,
  previewDuration,
  formatEditTimecode,
  formatClock,
  formatTime,
  timelineRows,
  snapTime,
} from '../../utils/timeline'
import { EditIconButton } from '../controls/edit-icon-button'
import { useTransitionDrop } from '../../hooks/use-transition-drop'
import { TransitionTrack } from '../transitions/transition-track'
import type { TransitionEditing } from '../../hooks/use-transition-editing'
import { TransitionControl } from '../transitions/transition-control'
import { TimelineClip } from './timeline-clip'
import { ClipDragOverlay } from './clip-drag-overlay'
import { ClipPlaceholder } from './clip-placeholder'
import type { ClipDrag } from '../../hooks/use-clip-gesture'
import { endOfAudioTracks } from './timeline-track-drop'
import type { VideoEditDocument } from '../../types'

const viewportOverscan = 192

function TrackInsertionLine() {
  return (
    <span
      aria-hidden
      data-track-insertion-guide
      className="pointer-events-none absolute inset-x-0 -top-1 z-[6] h-0.5 rounded-full bg-foreground"
    />
  )
}

export function EditTimeline({
  doc,
  selected,
  time,
  disabled,
  playing,
  playbackFrameRef,
  zoom,
  snapping,
  onViewport,
  onSkim,
  onScrub,
  onZoom,
  onSelect,
  onSeek,
  onCommit,
  colors,
  transitions,
  onReplaceTransition,
}: {
  colors?: ColorEditing
  transitions?: TransitionEditing
  onReplaceTransition?: () => void
  doc: VideoEditDocument
  selected: string | null
  time: number
  disabled: boolean
  playing: boolean
  playbackFrameRef?: Ref<(time: number) => void>
  zoom: number
  snapping: boolean
  onSkim?: (time?: number) => void
  onScrub?: (time?: number) => void
  onViewport?: (width: number) => void
  onZoom: (zoom: number) => void
  onSelect: (id: string) => void
  onSeek: (time: number) => void
  onCommit: (doc: VideoEditDocument) => void
}) {
  const { t } = useI18n()
  const [drag, setDrag] = useState<ClipDrag>()
  const dragPosition = drag?.ghost?.position
  const movingState = drag?.allowed ? 'allowed' : 'blocked'
  const drop = useTransitionDrop(transitions, zoom)
  const actions = useContext(ClipActionsContext)
  const selectedSet = useMemo(
    () => new Set(actions?.selectedIds ?? (selected ? [selected] : [])),
    [actions?.selectedIds, selected],
  )
  const [heights, setHeights] = useState<Record<string, number>>({})
  const scroller = useRef<HTMLDivElement>(null)
  const [viewport, setViewport] = useState(0)
  useTimelineZoom(scroller, viewport, zoom, time, onZoom)
  const [scrollLeft, setScrollLeft] = useState(0)
  const scroll = useFrameCallback(setScrollLeft)
  const { loadThumbnails } = useVideoEditorServices()
  const thumbnails = useMemo(
    () => (loadThumbnails ? createThumbnailCache(loadThumbnails) : null),
    [loadThumbnails],
  )
  useEffect(() => () => thumbnails?.dispose(), [thumbnails])
  const visibleRange = useMemo(
    () => ({
      start: Math.max(0, scrollLeft - viewportOverscan) / zoom,
      end: (scrollLeft + viewport + viewportOverscan) / zoom,
    }),
    [scrollLeft, viewport, zoom],
  )
  const duration = previewDuration(doc)
  const playheadPosition = Math.min(time, duration)
  const rows = useMemo(() => timelineRows(doc), [doc])
  const audioIds = rows.filter((r) => r.kind === 'audio').map((r) => r.id)
  const audioColors = useAudioTrackColors(audioIds)
  const insertBefore = drag?.insertBefore
  const length = Math.max(
    duration + 2,

    (doc.targetDuration ?? 0) + 1,
    viewport / zoom,
  )
  const videoCount = doc.clips.filter((clip) => clip.kind === 'video').length
  const previousTarget = useRef(doc.targetDuration)
  const previousVideoCount = useRef(0)
  useEffect(() => {
    const element = scroller.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      const width = Math.max(1, element.clientWidth - 92)
      setViewport(width)
      onViewport?.(width)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [onViewport])
  useEffect(() => {
    if (!viewport) return
    const addedVideo = videoCount > 0 && previousVideoCount.current === 0
    previousVideoCount.current = videoCount
    const targetChanged = doc.targetDuration !== previousTarget.current
    previousTarget.current = doc.targetDuration
    if (addedVideo || targetChanged) {
      onZoom(
        Math.max(
          timelineScale(viewport, 0),
          Math.min(
            timelineScale(viewport, 100),
            (viewport - 24) / Math.max(1, duration, doc.targetDuration ?? 0),
          ),
        ),
      )
      if (scroller.current) scroller.current.scrollLeft = 0
    }
  }, [videoCount, duration, doc.targetDuration, viewport, onZoom])
  const scrubTime = useRef<number | undefined>(undefined)
  const playheadLine = useRef<HTMLSpanElement>(null)
  const playheadLabel = useRef<HTMLSpanElement>(null)
  const lastPlaybackFrame = useRef<{ time: number; reportedTime: number }>(null)
  const positionPlayhead = useCallback(
    (current: number) => {
      const element = scroller.current
      const line = playheadLine.current
      const label = playheadLabel.current
      if (!element || !line || !label) return
      const at = Math.min(current, duration)
      const x = at * zoom
      let localX = x - element.scrollLeft
      if (playing && viewport > 0) {
        const rightEdge = Math.max(viewport * 0.2, viewport - 40)
        if (localX > rightEdge || localX < 0) {
          const anchor = localX < 0 ? viewport * 0.2 : rightEdge
          element.scrollLeft = Math.max(0, x - anchor)
          localX = x - element.scrollLeft
        }
      }
      let labelOffset = 0
      if (localX > viewport - 20) labelOffset = 100
      else if (localX >= 20) labelOffset = 50
      line.style.transform = `translate3d(calc(${x}px - 50%), 0, 0)`
      label.style.transform = `translate3d(calc(${x}px - ${labelOffset}%), 0, 0)`
      const clock = formatClock(at)
      if (label.textContent !== clock) label.textContent = clock
    },
    [duration, playing, viewport, zoom],
  )
  useImperativeHandle(
    playbackFrameRef,
    () => (current) => {
      lastPlaybackFrame.current = { time: current, reportedTime: time }
      positionPlayhead(current)
    },
    [positionPlayhead, time],
  )
  useLayoutEffect(() => {
    // 暂停时保留最新播放帧，直到精确停点或新的定位回写。
    if (!playing && lastPlaybackFrame.current?.reportedTime !== time)
      lastPlaybackFrame.current = null
    positionPlayhead(scrubTime.current ?? lastPlaybackFrame.current?.time ?? playheadPosition)
  }, [playing, time, playheadPosition, positionPlayhead, scrollLeft])
  const edges = useMemo(
    () =>
      snapping
        ? [
            0,
            duration,
            ...doc.clips.flatMap((c) => [c.start, c.start + clipDuration(c)]),
            ...(doc.colorClips ?? []).flatMap((c) => [c.start, c.start + c.duration]),
          ]
        : [],
    [doc.clips, doc.colorClips, duration, snapping],
  )
  const timeAt = (x: number) => Math.min(duration, snapTime(x / zoom, edges, 8 / zoom))
  const skimmer = useRef<HTMLDivElement>(null)
  const skimTime = useRef<number | undefined>(undefined)
  const skim = (x: number) => {
    if (!skimmer.current || playing) return
    // 悬停只看指针位置。吸附保留给实际拖动和点击定位。
    const at = Math.min(duration, x / zoom)
    if (skimTime.current === at) return
    skimTime.current = at
    skimmer.current.style.transform = `translate3d(${at * zoom}px,0,0)`
    skimmer.current.hidden = false
    onSkim?.(at)
  }
  const endSkim = () => {
    skimTime.current = undefined
    if (skimmer.current) skimmer.current.hidden = true
    onSkim?.()
  }
  useEffect(() => {
    if (playing) {
      skimTime.current = undefined
      if (skimmer.current) skimmer.current.hidden = true
      onSkim?.()
    }
  }, [playing, onSkim])
  const rowHeight = (kind: string) => {
    if (kind === 'video') return 64
    if (kind === 'text' || kind === 'color') return 24
    return 36
  }
  const toggleTrack = (id: string, property: 'hidden' | 'muted') =>
    onCommit({
      ...doc,
      tracks: {
        ...doc.tracks,
        [id]: {
          ...doc.tracks?.[id],
          [property]: !doc.tracks?.[id]?.[property],
        },
      },
    })
  const seek = (x: number, element: HTMLElement) =>
    onSeek(timeAt(x - element.getBoundingClientRect().left))
  const marquee = useClipMarquee(onSelect, disabled, seek)
  const previewSeek = (x: number, ruler: HTMLElement) => {
    const at = timeAt(x - ruler.getBoundingClientRect().left)
    if (at === scrubTime.current) return
    scrubTime.current = at
    lastPlaybackFrame.current = null
    positionPlayhead(at)
    ;(onScrub ?? onSeek)(at)
  }
  const lastScroll = useRef<number | undefined>(undefined)
  const scrubQueued = useRef(false)
  // 播放头靠近边缘时按距边缘的距离连续滚动，定位始终使用滚动后的标尺原点。
  const scrub = useFrameCallback((x: number, ruler: HTMLElement) => {
    scrubQueued.current = false
    const el = scroller.current
    if (!el) return
    const width = el.clientWidth - 92
    const edge = Math.min(32, width / 4)
    const local = x - el.getBoundingClientRect().left - 92
    const depth = local < edge ? local - edge : Math.max(0, local - width + edge)
    if (edge > 0 && depth) {
      const now = performance.now()
      const elapsed = Math.min(32, now - (lastScroll.current ?? now - 1000 / 60))
      const speed = Math.sign(depth) * (120 + 480 * Math.min(1, Math.abs(depth) / edge))
      const before = el.scrollLeft
      el.scrollLeft = Math.max(
        0,
        Math.min(Math.max(before, duration * zoom - width + 24), before + (speed * elapsed) / 1000),
      )
      if (el.scrollLeft !== before) {
        lastScroll.current = now
      } else lastScroll.current = undefined
    } else lastScroll.current = undefined
    previewSeek(x, ruler)
    if (lastScroll.current !== undefined) return 'repeat' as const
  })
  const cancelScrub = () => {
    scrub.cancel()
    scrubQueued.current = false
    if (scrubTime.current === undefined) return
    scrubTime.current = undefined
    onScrub?.()
    positionPlayhead(playheadPosition)
  }
  return (
    <section
      data-edit-timeline
      data-moving-clips={drag?.moving ? true : undefined}
      data-edit-zoom={zoom}
      data-edit-snap={snapping}
      tabIndex={-1}
      ref={scroller}
      onPointerMoveCapture={(event) => {
        if (event.buttons || scrubTime.current !== undefined) return
        const box = event.currentTarget.getBoundingClientRect()
        const x = event.clientX - box.left - 92
        if (
          !onSkim ||
          event.currentTarget.ownerDocument.activeElement?.matches(
            'textarea, .edit-preview-stage input, .edit-text-style input',
          ) ||
          playing ||
          event.pointerType === 'touch' ||
          x < 0
        ) {
          endSkim()
          return
        }
        skim(x + event.currentTarget.scrollLeft)
      }}
      onPointerDownCapture={endSkim}
      onPointerLeave={endSkim}
      {...drop.handlers}
      onScroll={(event) => {
        const next = event.currentTarget.scrollLeft
        // 播放跟随时用预渲染区域覆盖小步滚动，避免每帧重建可见片段和刻度。
        if (!playing || Math.abs(next - scrollLeft) >= viewportOverscan / 2) scroll.schedule(next)
      }}
      className="relative min-h-0 flex-1 overflow-auto select-none"
      aria-label={t('videoEditor.timeline')}
    >
      {drag?.ghost && <ClipDragOverlay ghost={drag.ghost} />}
      <div
        data-edit-track-grid
        {...marquee.events}
        className="relative grid min-h-full"
        style={{
          width: 92 + length * zoom,
          gridTemplateColumns: `92px ${length * zoom}px`,
          gridTemplateRows: `26px ${rows.map((r) => `${(heights[r.id] ?? rowHeight(r.kind)) + 8}px`).join(' ')} minmax(24px,1fr)`,
        }}
      >
        {marquee.rect && (
          <div
            aria-hidden
            className="pointer-events-none absolute z-[7] border border-primary bg-primary/15"
            style={marquee.rect}
          />
        )}
        <div
          className="sticky top-0 left-0 z-[11] bg-surface"
          style={{ gridColumn: 1, gridRow: 1 }}
        />
        <div
          style={{ gridColumn: 2, gridRow: '1 / -1' }}
          role="slider"
          tabIndex={0}
          aria-label={t('videoEditor.playhead')}
          aria-valuemin={0}
          aria-valuemax={duration}
          aria-valuenow={playheadPosition}
          aria-valuetext={formatEditTimecode(playheadPosition, doc.frameRate)}
          className="group/playhead pointer-events-none relative grid cursor-ew-resize touch-none grid-rows-subgrid outline-none"
          onKeyDown={(e) => {
            if (e.altKey || e.ctrlKey || e.metaKey) return
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault()
              onSeek(
                Math.max(
                  0,
                  Math.min(
                    duration,
                    adjacentEditFrame(
                      playheadPosition,
                      e.key === 'ArrowLeft' ? -1 : 1,
                      doc.frameRate,
                    ),
                  ),
                ),
              )
            }
            if (e.key === 'Home' || e.key === 'End') {
              e.preventDefault()
              onSeek(e.key === 'Home' ? 0 : duration)
            }
          }}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            e.preventDefault()
            e.currentTarget.focus({ preventScroll: true })
            scrub.cancel()
            scrubQueued.current = false
            lastScroll.current = undefined
            e.currentTarget.setPointerCapture(e.pointerId)
            previewSeek(e.clientX, e.currentTarget)
          }}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
            // 每帧的首个位置立即送往预览，其余移动合并到下一次绘制。
            if (!scrubQueued.current) previewSeek(e.clientX, e.currentTarget)
            scrubQueued.current = true
            scrub.schedule(e.clientX, e.currentTarget)
          }}
          onPointerUp={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
            scrub.cancel()
            scrubQueued.current = false
            const finalTime = timeAt(e.clientX - e.currentTarget.getBoundingClientRect().left)
            scrubTime.current = undefined
            onScrub?.()
            positionPlayhead(finalTime)
            onSeek(finalTime)
            e.currentTarget.releasePointerCapture(e.pointerId)
          }}
          onPointerCancel={cancelScrub}
          onLostPointerCapture={cancelScrub}
        >
          {drag?.guide !== undefined && (
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 z-[6] w-px bg-primary"
              style={{ left: drag.guide * zoom }}
            />
          )}
          <TimelineRuler
            zoom={zoom}
            start={visibleRange.start}
            end={Math.min(length, visibleRange.end)}
            frameRate={doc.frameRate}
            playheadLabelRef={playheadLabel}
          />
          <div
            ref={skimmer}
            hidden
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-0 z-[6] w-px bg-amber-300/45"
          />
          <span
            ref={playheadLine}
            aria-hidden
            className="edit-playhead pointer-events-auto absolute inset-y-0 left-0 z-[5] w-3"
          >
            <span className="absolute inset-y-0 left-1/2 w-px bg-foreground" />
          </span>
          {doc.targetDuration !== undefined && (
            <span
              className="pointer-events-none absolute top-[26px] z-[1] border-l-2 border-primary pl-1 text-xs whitespace-nowrap text-foreground"
              style={{ left: doc.targetDuration * zoom }}
            >
              {t('videoEditor.targetAt', {
                time: formatTime(doc.targetDuration),
              })}
            </span>
          )}
        </div>
        {rows.map((row, i) => (
          <div
            key={`controls-${row.id}`}
            className="sticky left-0 z-10 flex items-center justify-center gap-2 bg-surface pb-1"
            style={{ gridColumn: 1, gridRow: i + 2 }}
          >
            <TrackHeightControl
              index={i + 1}
              min={row.kind === 'text' || row.kind === 'color' ? 24 : 28}
              height={heights[row.id] ?? rowHeight(row.kind)}
              onChange={(height) => setHeights((current) => ({ ...current, [row.id]: height }))}
            />
            <EditIconButton
              className="size-6 rounded-md"
              label={doc.tracks?.[row.id]?.muted ? 'unmute' : 'mute'}
              icon={
                doc.tracks?.[row.id]?.muted || row.kind === 'text' || row.kind === 'color'
                  ? VolumeX
                  : Volume2
              }
              active={Boolean(doc.tracks?.[row.id]?.muted)}
              disabled={disabled || row.kind === 'text' || row.kind === 'color'}
              onClick={() => toggleTrack(row.id, 'muted')}
            />
            <EditIconButton
              className="size-6 rounded-md"
              label={doc.tracks?.[row.id]?.hidden ? 'showTrack' : 'hideTrack'}
              icon={doc.tracks?.[row.id]?.hidden ? EyeOff : Eye}
              active={Boolean(doc.tracks?.[row.id]?.hidden)}
              disabled={disabled}
              onClick={() => toggleTrack(row.id, 'hidden')}
            />
          </div>
        ))}
        <div
          data-edit-track-empty
          className="relative"
          style={{ gridColumn: 2, gridRow: rows.length + 2 }}
          onPointerDown={(event) => {
            if (event.button === 0) {
              if (!actions) onSelect('')
              if (!actions || disabled) seek(event.clientX, event.currentTarget)
            }
          }}
        >
          {insertBefore === endOfAudioTracks && <TrackInsertionLine />}
        </div>
        {rows.map((row, i) => (
          <div
            key={row.id}
            data-edit-track={row.id}
            data-edit-track-kind={row.kind}
            className="relative mb-2"
            style={{
              gridColumn: 2,
              gridRow: i + 2,
              opacity: doc.tracks?.[row.id]?.hidden ? 0.35 : 1,
            }}
          >
            {insertBefore === row.id && <TrackInsertionLine />}
            {dragPosition &&
              drag?.placeholders
                ?.filter((item) => item.row === row.id)
                .map((item) => (
                  <ClipPlaceholder key={item.id} item={item} position={dragPosition} zoom={zoom} />
                ))}
            {drag?.dropRow === row.id && (
              <span
                aria-hidden
                data-track-drop-target
                className="pointer-events-none absolute inset-0 z-[6] rounded-control ring-1 ring-foreground/70 ring-inset"
              />
            )}
            <ContextMenu>
              <ContextMenuTrigger asChild disabled={disabled || !actions?.canPaste}>
                <div
                  data-edit-track-background
                  className="absolute inset-0"
                  onPointerDown={(event) => {
                    if (event.button === 0 && !actions) onSelect('')
                    if (event.button === 2 || !actions || disabled)
                      seek(event.clientX, event.currentTarget)
                  }}
                />
              </ContextMenuTrigger>
              <ContextMenuContent className="z-[1610]">
                <ContextMenuItem onSelect={() => actions?.pasteClip()}>
                  {t('videoEditor.pasteClip')}
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
            {row.kind === 'color' &&
              colors &&
              row.grades.map((clip) => (
                <ColorTrackClip
                  onDrag={setDrag}
                  moving={drag?.moving?.has(clip.id)}
                  key={clip.id}
                  clip={colors.display?.find((c) => c.id === clip.id) ?? clip}
                  shift={((drag?.starts?.get(clip.id) ?? clip.start) - clip.start) * zoom}
                  snapping={snapping}
                  doc={doc}
                  time={time}
                  editing={colors}
                  neighbors={row.grades}
                  zoom={zoom}
                  end={length}
                />
              ))}
            {row.clips
              .filter(
                (clip) =>
                  selectedSet.has(clip.id) ||
                  ((drag?.starts?.get(clip.id) ?? clip.start) <= visibleRange.end &&
                    (drag?.starts?.get(clip.id) ?? clip.start) + clipDuration(clip) >=
                      visibleRange.start),
              )
              .map((clip) => (
                <TimelineClip
                  key={clip.id}
                  clip={clip}
                  audioColor={audioColors.get(row.id)}
                  visibleRange={visibleRange}
                  loadThumbnails={thumbnails?.load}
                  doc={doc}
                  selected={selectedSet.has(clip.id)}
                  moving={drag?.moving?.has(clip.id) ? movingState : undefined}
                  shift={((drag?.starts?.get(clip.id) ?? clip.start) - clip.start) * zoom}
                  onDrag={setDrag}
                  zoom={zoom}
                  time={time}
                  snapping={snapping}
                  disabled={disabled}
                  onSelect={onSelect}
                  onCommit={onCommit}
                />
              ))}
            {row.kind === 'video' &&
              (transitions && onReplaceTransition ? (
                <TransitionTrack
                  rowId={row.id}
                  target={drop.target}
                  editing={transitions}
                  zoom={zoom}
                  visibleRange={visibleRange}
                  onReplace={onReplaceTransition}
                />
              ) : (
                row.id === 'video' && (
                  <TransitionControl
                    doc={doc}
                    zoom={zoom}
                    visibleRange={visibleRange}
                    disabled={disabled}
                    onSeek={onSeek}
                    onCommit={onCommit}
                  />
                )
              ))}
          </div>
        ))}
      </div>
    </section>
  )
}
