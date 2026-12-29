import { useEffect, useState, type ReactNode, type RefObject } from 'react'
import { Minimize, Pause, Play } from 'lucide-react'
import { snapSliderValue, useSlider } from '@/components/video-editor/hooks/use-slider'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { VideoEditDocument } from '../../types'
import {
  adjacentEditFrame,
  EDIT_FRAME_RATE,
  formatEditTimecode,
  previewDuration,
} from '../../utils/timeline'
import { useI18n } from '../../video-editor-context'
import { EditIconButton } from '../controls/edit-icon-button'
import { EditPreview } from './edit-preview'

export type FullscreenActions = {
  volume: ReactNode
  playDisabled: boolean
  onTogglePlay: () => void
  onExit: () => void
  onScrub: (time?: number) => void
  onSeek: (time: number) => void
}

function FrameBubble({
  doc,
  time,
  percent,
}: {
  doc: VideoEditDocument
  time: number
  percent: number
}) {
  const [failed, setFailed] = useState(false)
  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute bottom-full mb-1 -translate-x-1/2 overflow-hidden rounded-control border border-border bg-black text-center text-xs font-medium tabular-nums shadow-dropdown',
        failed ? 'px-2 py-1' : 'aspect-video w-40 [&_canvas]:object-contain',
      )}
      style={{ left: `clamp(5rem, ${percent}%, 100% - 5rem)` }}
    >
      {!failed && (
        <EditPreview
          thumbnail
          doc={doc}
          time={time}
          playing={false}
          scrubbing
          previewMuted
          onTime={() => {}}
          onStop={() => {}}
          onError={() => setFailed(true)}
        />
      )}
      <span
        className={cn(
          !failed &&
            'absolute inset-x-0 bottom-0 bg-linear-to-t from-black/90 to-transparent pt-4 pb-1',
        )}
      >
        {formatEditTimecode(time, doc.frameRate)}
      </span>
    </div>
  )
}

export function FullscreenControls({
  stageRef,
  doc,
  time,
  playing,
  volume,
  playDisabled,
  onTogglePlay,
  onExit,
  onScrub,
  onSeek,
}: FullscreenActions & {
  stageRef: RefObject<HTMLDivElement | null>
  doc: VideoEditDocument
  time: number
  playing: boolean
}) {
  const { t } = useI18n()
  const [idle, setIdle] = useState(false)
  const [hover, setHover] = useState<number>()
  const duration = previewDuration(doc)
  const fps = doc.frameRate ?? EDIT_FRAME_RATE
  // 用帧数作为滑杆单位，避免反复累加 1/30 秒导致帧号漂移。
  const { trackProps, sliderProps, percent, dragging } = useSlider({
    value: time * fps,
    max: duration * fps,
    'aria-label': t('videoEditor.playhead'),
    formatValueText: (frame) => formatEditTimecode(frame / fps, fps),
    onValueChange: (frame) => onScrub(frame / fps),
    onValueCommit: (frame) => {
      onScrub()
      onSeek(frame / fps)
    },
    onValueCancel: () => onScrub(),
  })
  const previewTime = dragging ? time : hover
  useEffect(() => {
    if (!playing || dragging) return
    const stage = stageRef.current!
    let timer: number
    const wake = () => {
      setIdle(false)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        if (
          stage.querySelector(
            '.edit-fullscreen-controls :focus-visible, .edit-fullscreen-controls :active',
          )
        )
          return
        setIdle(true)
        setHover(undefined)
      }, 2500)
    }
    wake()
    const events = ['pointermove', 'pointerdown', 'pointerup', 'keydown', 'focusin', 'focusout']
    for (const event of events) stage.addEventListener(event, wake, true)
    return () => {
      window.clearTimeout(timer)
      for (const event of events) stage.removeEventListener(event, wake, true)
    }
  }, [playing, dragging, stageRef])

  return (
    <div
      data-video-editor-controls
      data-idle={(playing && idle && !dragging) || undefined}
      className="edit-fullscreen-controls absolute inset-x-0 bottom-0 bg-linear-to-t from-black/90 via-black/70 to-transparent pt-16 text-foreground select-none data-[idle]:pointer-events-none data-[idle]:opacity-0 motion-safe:transition-opacity motion-safe:duration-200"
    >
      <div
        {...trackProps}
        className="group/seek relative flex h-8 cursor-pointer touch-none items-center"
        onPointerMove={(event) => {
          trackProps.onPointerMove(event)
          if (dragging || event.pointerType === 'touch') return
          const rect = event.currentTarget.getBoundingClientRect()
          const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
          setHover(snapSliderValue(ratio * duration * fps, 0, duration * fps, 1) / fps)
        }}
        onPointerLeave={() => setHover(undefined)}
        onPointerDown={(event) => {
          setHover(undefined)
          trackProps.onPointerDown(event)
        }}
      >
        {previewTime !== undefined && (
          <FrameBubble doc={doc} time={previewTime} percent={(100 * previewTime) / duration} />
        )}
        <div
          {...sliderProps}
          role="slider"
          tabIndex={sliderProps.tabIndex}
          aria-valuenow={sliderProps['aria-valuenow']}
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
              sliderProps.onKeyDown(event)
              return
            }
            event.preventDefault()
            event.stopPropagation()
            const next = adjacentEditFrame(time, event.key === 'ArrowLeft' ? -1 : 1, fps)
            onSeek(Math.min(duration, Math.max(0, next)))
          }}
          className="absolute inset-0 flex items-center rounded-control outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <div
            className={cn(
              'relative w-full rounded-full bg-foreground/45',
              dragging
                ? 'h-[5px]'
                : 'h-[3px] group-hover/seek:h-[5px] group-has-[:focus-visible]/seek:h-[5px]',
            )}
          >
            <div className="h-full rounded-full bg-foreground" style={{ width: percent + '%' }} />
            <span
              className={cn(
                'absolute top-1/2 size-3 -translate-1/2 rounded-full bg-foreground motion-safe:transition-opacity',
                !dragging &&
                  'opacity-0 group-hover/seek:opacity-100 group-has-[:focus-visible]/seek:opacity-100',
              )}
              style={{ left: percent + '%' }}
            />
          </div>
        </div>
      </div>
      <div className="-mx-2 flex items-center gap-2 sm:gap-3">
        <EditIconButton
          label={playing ? 'pause' : 'play'}
          icon={playing ? Pause : Play}
          className="[&_svg]:fill-current"
          disabled={playDisabled}
          onClick={onTogglePlay}
        />
        <div className="flex min-w-0 items-center gap-1 text-xs font-medium whitespace-nowrap tabular-nums sm:gap-2 sm:text-sm">
          <span>{formatEditTimecode(time, fps)}</span>
          <span className="text-placeholder">/</span>
          <span className="text-muted-foreground">{formatEditTimecode(duration, fps)}</span>
        </div>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          {volume}
          <EditIconButton label="exitFullscreen" icon={Minimize} onClick={onExit} />
        </div>
      </div>
    </div>
  )
}
