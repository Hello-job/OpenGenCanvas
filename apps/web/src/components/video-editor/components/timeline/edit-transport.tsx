import { ClipTrimBeforeIcon, ClipTrimAfterIcon, ClipSplitIcon } from '../controls/clip-icons'
import { timelineScale, timelinePercent } from '../../hooks/use-timeline-zoom'

import {
  Pause,
  Play,
  Redo2,
  Type,
  Captions,
  Undo2,
  AudioLines,
  Volume2,
  VolumeX,
  Magnet,
  BetweenHorizontalStart,
  Plus,
  Minus,
  Minimize2,
  ZoomIn,
  ZoomOut,
  Scan,
} from 'lucide-react'
import { EditLinkControls } from './edit-link-controls'
import { BubbleSlider } from '@/components/video-editor/components/controls/range-slider-bubble'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'
import { useSyncExternalStore } from 'react'
import type { TimelinePreview } from '../../store/timeline-draft'
import { useI18n } from '../../video-editor-context'
import {
  clipDuration,
  previewDuration,
  formatClock,
  formatEditTimecode,
  splitClip,
  trimToPlayhead,
} from '../../utils/timeline'
import { EditIconButton } from '../controls/edit-icon-button'
import { isSubtitle, MAX_SUBTITLES } from '../../utils/subtitles'
import type { useVideoEditor } from '../../hooks/use-video-editor'

import type { ColorEditing } from '../../hooks/use-color-track'

function PlayheadClock({
  timelinePreview,
  time,
  frameRate,
  compact,
}: {
  timelinePreview: TimelinePreview
  time: number
  frameRate?: number
  compact: boolean
}) {
  const at =
    useSyncExternalStore(timelinePreview.subscribe, () => timelinePreview.getSnapshot().scrub) ??
    time
  const code = formatEditTimecode(at, frameRate)
  return <span title={code}>{compact ? formatClock(at) : code}</span>
}

export function EditTransport({
  timelinePreview,
  colors,
  transitionSelected,
  session,
  zoom,
  timelineWidth = 800,
  snapping,
  previewMuted,
  togglePlay,
  onAddText,
  onSubtitles,
  subtitlesOpen,
  onZoom,
  onSnap,
  onTogglePreviewMute,
  onBack,
  onFullscreen,
  expandedWorkspace = false,
}: {
  timelinePreview: TimelinePreview
  colors?: ColorEditing
  transitionSelected?: boolean
  session: ReturnType<typeof useVideoEditor>
  zoom: number
  timelineWidth?: number
  snapping: boolean
  previewMuted: boolean
  togglePlay: () => void
  onAddText: () => void
  onSubtitles: () => void
  subtitlesOpen: boolean
  onZoom: (zoom: number) => void
  onSnap: () => void
  onTogglePreviewMute: () => void
  onBack?: () => void
  onFullscreen: () => void
  expandedWorkspace?: boolean
}) {
  const { t } = useI18n()
  const { doc, playing, selected, busy, time } = session
  const duration = previewDuration(doc)
  const clipAt = (at: number) =>
    doc.clips.find((c) => c.id === selected) ??
    doc.clips.find(
      (c) => c.kind === 'video' && !c.overlay && at >= c.start && at < c.start + clipDuration(c),
    )
  const clip = clipAt(time)
  const disabled = Boolean(busy) || session.readOnly
  const grade = colors?.selected
  const outside =
    transitionSelected ||
    (grade
      ? !colors.canSplit(grade)
      : !clip || time - clip.start < 0.1 || clip.start + clipDuration(clip) - time < 0.1)
  const trimAtPlayhead = (edge: 'in' | 'out') => {
    const at = session.getPlaybackTime()
    if (grade) {
      if (!colors.canSplit(grade, at)) return
      const start = edge === 'in' ? at : grade.start
      const end = edge === 'in' ? grade.start + grade.duration : at
      colors.update({ ...grade, start, duration: end - start })
      return
    }
    const target = clipAt(at)
    if (target) session.commit(trimToPlayhead(doc, target.id, at, edge))
  }
  return (
    <div
      data-video-editor-controls
      className={cn(
        'grid shrink-0 grid-cols-1 items-center gap-1 border-b border-border px-2 py-1 sm:grid-cols-[auto_1fr] md:grid-cols-[1fr_auto_1fr] md:px-3',
        expandedWorkspace && 'grid-cols-[auto_1fr] md:min-h-12',
      )}
    >
      <div
        className={cn(
          'flex min-w-0 items-center gap-1 overflow-x-auto sm:col-span-2 md:col-span-1',
          expandedWorkspace && 'col-span-2',
        )}
      >
        <EditIconButton
          label="undo"
          icon={Undo2}
          disabled={disabled || !session.canUndo}
          onClick={session.undo}
        />
        <EditIconButton
          label="redo"
          icon={Redo2}
          disabled={disabled || !session.canRedo}
          onClick={session.redo}
        />
        <EditIconButton
          label="split"
          icon={ClipSplitIcon}
          disabled={disabled || outside}
          onClick={() => {
            if (grade) {
              colors.split(grade)
              return
            }
            const at = session.getPlaybackTime()
            const target = clipAt(at)
            if (target) session.commit(splitClip(doc, target.id, at, crypto.randomUUID()))
          }}
        />
        <EditIconButton
          label="trimBefore"
          icon={ClipTrimBeforeIcon}
          disabled={disabled || outside}
          onClick={() => trimAtPlayhead('in')}
        />
        <EditIconButton
          label="trimAfter"
          icon={ClipTrimAfterIcon}
          disabled={disabled || outside}
          onClick={() => trimAtPlayhead('out')}
        />
        {session.supportsAudioSeparation && (
          <EditIconButton
            label={session.canRestoreAudio ? 'restoreAudio' : 'separateAudio'}
            icon={AudioLines}
            disabled={!session.canSeparateAudio && !session.canRestoreAudio}
            onClick={() => void session.toggleAudioSeparation()}
          />
        )}
        {!expandedWorkspace && (
          <>
            <EditIconButton
              label="addText"
              icon={Type}
              active={clip?.kind === 'text' && clip.textType !== 'subtitle'}
              disabled={disabled}
              onClick={onAddText}
            />
            <EditIconButton
              label="subtitles"
              icon={Captions}
              active={subtitlesOpen}
              disabled={disabled || doc.clips.filter(isSubtitle).length >= MAX_SUBTITLES}
              onClick={onSubtitles}
            />
          </>
        )}
      </div>
      <div className="flex items-center justify-center gap-1 text-[0.8125rem]/5 tabular-nums sm:justify-start md:justify-center md:gap-2">
        <PlayheadClock
          timelinePreview={timelinePreview}
          time={time}
          frameRate={doc.frameRate}
          compact={expandedWorkspace}
        />
        <Button
          variant="ghost"
          size="icon"
          aria-label={t(playing ? 'videoEditor.pause' : 'videoEditor.play')}
          disabled={disabled || !duration || session.missing}
          onClick={togglePlay}
          className={cn(
            'size-8 rounded-full text-foreground hover:bg-surface-hover',
            !expandedWorkspace && 'bg-secondary',
          )}
        >
          {playing ? (
            <Pause className="size-4 fill-current" />
          ) : (
            <Play className="size-4 fill-current" />
          )}
        </Button>
        <span className="text-placeholder" title={formatEditTimecode(duration, doc.frameRate)}>
          {expandedWorkspace ? formatClock(duration) : formatEditTimecode(duration, doc.frameRate)}
        </span>
        {!expandedWorkspace && (
          <>
            <EditIconButton
              label={previewMuted ? 'unmutePreview' : 'mutePreview'}
              icon={previewMuted ? VolumeX : Volume2}
              active={previewMuted}
              disabled={!duration}
              onClick={onTogglePreviewMute}
            />
            <EditIconButton label="fullscreen" icon={Scan} onClick={onFullscreen} />
          </>
        )}
      </div>
      <div className="flex min-w-0 items-center gap-1 overflow-x-auto sm:justify-end-safe">
        {expandedWorkspace && <EditLinkControls session={session} disabled={disabled} />}
        <EditIconButton
          label="snapping"
          icon={expandedWorkspace ? BetweenHorizontalStart : Magnet}
          active={snapping}
          onClick={onSnap}
        />
        <EditIconButton
          label="zoomOut"
          icon={expandedWorkspace ? Minus : ZoomOut}
          disabled={zoom <= timelineScale(timelineWidth, 0)}
          onClick={() => onZoom(Math.max(timelineScale(timelineWidth, 0), zoom / 1.25))}
        />
        <BubbleSlider
          aria-label={t('videoEditor.zoom')}
          size="sm"
          className="hidden w-20 sm:flex"
          min={0}
          max={100}
          format={(value) => `${Math.round(value)}%`}
          value={timelinePercent(timelineWidth, zoom)}
          onValueChange={(value) => onZoom(timelineScale(timelineWidth, value))}
        />
        <EditIconButton
          label="zoomIn"
          icon={expandedWorkspace ? Plus : ZoomIn}
          disabled={zoom >= timelineScale(timelineWidth, 100)}
          onClick={() => onZoom(Math.min(timelineScale(timelineWidth, 100), zoom * 1.25))}
        />
        {onBack && <EditIconButton label="returnCanvas" icon={Minimize2} onClick={onBack} />}
      </div>
    </div>
  )
}
