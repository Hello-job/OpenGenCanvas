import { ClipContextMenu } from './clip-context-menu'
import { memo, useContext, type PointerEvent } from 'react'
import { useClipGesture, type ClipDrag } from '../../hooks/use-clip-gesture'
import { prepareClipMove } from '../../utils/clip-drag'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip as TooltipLabel } from '@opengencanvas/ui/components/ui/beui/tooltip'
import type { AudioTrackColor } from '../../hooks/use-audio-track-colors'
import { ClipActionsContext, useI18n } from '../../video-editor-context'
import { cn } from '@opengencanvas/ui/lib/utils'
import { VideoClipStrip } from './video-clip-strip'
import { TimelineAudioControls } from './timeline-audio-controls'
import { AudioClipWaveform } from './audio-clip-waveform'
import { clipDuration, isMainClip, moveVideo, normalizeEdit, trimClip } from '../../utils/timeline'
import type { EditClip, VideoEditDocument, VideoEditorServices } from '../../types'
import { isSubtitle } from '../../utils/subtitles'
import { insertTimelineTracks } from '../../utils/move-timeline-clips'
import { measureTrackSlots } from './timeline-track-drop'

export const TimelineClip = memo(function TimelineClip({
  clip,
  audioColor,
  visibleRange,
  loadThumbnails,
  doc,
  selected,
  moving,
  shift = 0,
  onDrag,
  zoom,
  time,
  snapping,
  disabled,
  onSelect,
  onCommit,
}: {
  clip: EditClip
  audioColor?: AudioTrackColor
  visibleRange?: { start: number; end: number }
  loadThumbnails?: VideoEditorServices['loadThumbnails']
  doc: VideoEditDocument
  selected: boolean
  moving?: 'allowed' | 'blocked'
  shift?: number
  onDrag: (drag?: ClipDrag) => void
  zoom: number
  time: number
  snapping: boolean
  disabled: boolean
  onSelect: (id: string) => void
  onCommit: (doc: VideoEditDocument) => void
}) {
  const { t } = useI18n()
  const actions = useContext(ClipActionsContext)
  const multiple = selected && (actions?.selectedIds.length ?? 0) > 1
  const toggle = () => {
    if (!actions) return onSelect(clip.id)
    const ids = actions.selectedIds
    onSelect('')
    actions.setSelection(
      ids.includes(clip.id) ? ids.filter((id) => id !== clip.id) : [...ids, clip.id],
    )
  }
  const { gesture, preview, setPreview, startGesture, finishGesture, cancelDrag, schedule } =
    useClipGesture({
      clip,
      doc,
      multiple,
      zoom,
      time,
      snapping,
      disabled,
      onSelect,
      onCommit,
      onDrag,
    })
  const displayed = preview ?? clip
  const showAudio =
    displayed.kind !== 'text' &&
    displayed.source.kind !== 'image' &&
    (displayed.kind === 'audio' || !displayed.muted)
  const events = (mode: 'move' | 'in' | 'out') => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (disabled || e.button !== 0) return
      e.preventDefault()
      e.currentTarget.focus({ preventScroll: true })
      if (mode === 'move' && (e.ctrlKey || e.metaKey || e.shiftKey)) {
        toggle()
        return
      }
      startGesture(mode, e.clientX, e.clientY, e.currentTarget)
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      if (gesture.current && e.currentTarget.hasPointerCapture(e.pointerId))
        schedule(e.clientX, e.clientY)
    },
    onLostPointerCapture: cancelDrag,
    onPointerCancel: cancelDrag,
    onPointerUp: finishGesture,
  })
  const width = Math.max(6, clipDuration(displayed) * zoom)
  const left = displayed.start * zoom + (moving ? 0 : shift)
  const visibleFrom = visibleRange ? visibleRange.start * zoom - left : 0
  const visibleTo = visibleRange ? visibleRange.end * zoom - left : width
  const content = (
    <Button
      variant="ghost"
      aria-label={clip.kind === 'text' ? clip.text : clip.source.label}
      aria-pressed={selected}
      aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
      disabled={disabled}
      className={cn(
        'edit-clip-content relative h-full w-full touch-none overflow-hidden p-0 transition-none hover:bg-transparent active:bg-transparent',
        moving ? 'enabled:cursor-grabbing' : 'enabled:cursor-grab',
      )}
      {...events('move')}
      onClick={(e) => {
        if (e.detail !== 0) return
        if (e.ctrlKey || e.metaKey || e.shiftKey) toggle()
        else onSelect(clip.id)
      }}
      onKeyDown={(e) => {
        if (!e.altKey) return
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          e.stopPropagation()
          const timeline = e.currentTarget.closest('[data-edit-timeline]')!
          const source = e.currentTarget.closest('[data-edit-track]')
          const rows = Array.from(timeline.querySelectorAll('[data-edit-track]'))
          const empty = timeline.querySelector('[data-edit-track-empty]')
          if (empty) rows.push(empty)
          const i = source ? rows.indexOf(source) : -1
          let row = rows[i + (e.key === 'ArrowUp' ? -1 : 2)]
          if (!row && e.key === 'ArrowUp' && isMainClip(clip)) row = rows[i]
          if (!row && e.key === 'ArrowDown' && rows.at(-1)?.hasAttribute('data-edit-track-empty'))
            row = rows.at(-1)!
          if (!row) return
          const group = multiple
            ? doc.clips.filter((item) => actions?.selectedIds.includes(item.id))
            : [clip]
          const drop = measureTrackSlots(timeline, prepareClipMove(doc, group))(
            0,
            row.getBoundingClientRect().top,
            true,
          )
          if (!drop || !('insertion' in drop)) return
          const next = insertTimelineTracks(
            doc,
            group.map((item) => item.id),
            0,
            drop.insertion,
          )
          if (next === doc) return
          onCommit(next)
          requestAnimationFrame(() =>
            timeline
              .querySelector<HTMLButtonElement>(
                `[data-edit-clip="${CSS.escape(clip.id)}"] > .edit-clip-content`,
              )
              ?.focus({ preventScroll: true }),
          )
          return
        }
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        const direction = e.key === 'ArrowLeft' ? -1 : 1
        if (isMainClip(clip) && !doc.freeMain) onCommit(moveVideo(doc, clip.id, direction))
        else
          onCommit({
            ...doc,
            clips: doc.clips.map((c) =>
              c.id === clip.id ? { ...c, start: Math.max(0, c.start + direction * 0.1) } : c,
            ),
          })
      }}
    >
      {displayed.kind === 'video' && (
        <VideoClipStrip
          clip={displayed}
          width={width}
          loadThumbnails={loadThumbnails}
          visibleFrom={visibleFrom}
          visibleTo={visibleTo}
        />
      )}
      {showAudio && (
        <span
          className={cn(
            'pointer-events-none absolute inset-x-0 bottom-0 overflow-hidden',
            displayed.kind === 'audio' ? 'h-full' : 'h-4 max-h-[35%] bg-[var(--edit-audio-track)]',
          )}
        >
          <AudioClipWaveform
            clip={displayed}
            width={width}
            visibleFrom={visibleFrom}
            visibleTo={visibleTo}
            playhead={(time - displayed.start) * zoom}
          />
        </span>
      )}
      {clip.kind === 'text' && <span className="truncate px-3 text-white/85">{clip.text}</span>}
    </Button>
  )
  return (
    <ClipContextMenu
      clip={clip}
      doc={doc}
      time={time}
      disabled={disabled}
      onCommit={onCommit}
      onSelect={onSelect}
    >
      <div
        data-edit-clip={clip.id}
        data-clip-moving={moving}
        onKeyDownCapture={(e) => {
          if (e.key === 'Escape' && gesture.current) {
            e.preventDefault()
            e.stopPropagation()
            cancelDrag()
          }
        }}
        className={cn(
          'edit-clip group/clip absolute inset-y-0',
          `edit-clip-${clip.kind}`,
          audioColor && `edit-clip-audio-${audioColor}`,
          isSubtitle(clip) && 'edit-clip-subtitle',
          selected && 'edit-clip-selected',
          moving === 'allowed' && 'opacity-0',
          moving === 'blocked' && 'opacity-25',
        )}
        style={{
          left: displayed.start * zoom,
          width,
          transform: shift ? `translate3d(${shift}px,0,0)` : undefined,
        }}
      >
        {clip.kind === 'audio' ? (
          <TooltipLabel
            content={clip.source.label}
            disabled={!!moving}
            className="pointer-events-none max-w-[min(20rem,90vw)] break-all"
          >
            {content}
          </TooltipLabel>
        ) : (
          content
        )}
        {!disabled && showAudio && width >= 32 && (
          <TimelineAudioControls
            clip={displayed}
            width={width}
            onDraft={setPreview}
            moveClip={{
              select: (multiple) => (multiple ? toggle() : onSelect(clip.id)),
              start: (x, y, target) => startGesture('move', x, y, target),
              preview: schedule,
              finish: finishGesture,
              cancel: cancelDrag,
            }}
            onCommit={(next) =>
              onCommit({
                ...doc,
                clips: doc.clips.map((c) => (c.id === clip.id ? next : c)),
              })
            }
          />
        )}
        {!multiple &&
          (selected || width >= 32) &&
          (['in', 'out'] as const).map((edge) => (
            <Button
              key={edge}
              variant="ghost"
              disabled={disabled}
              aria-label={t(
                edge === 'in' ? 'videoEditor.trimStartHandle' : 'videoEditor.trimEndHandle',
              )}
              className={cn(
                'edit-trim-handle absolute inset-y-0 h-full w-6 touch-none rounded-none p-0 transition-none active:bg-transparent',
                !selected && 'opacity-0 group-hover/clip:opacity-100 focus-visible:opacity-100',
                edge === 'in'
                  ? 'right-[max(calc(100%-1rem),75%)] cursor-ew-resize'
                  : 'left-[max(calc(100%-1rem),75%)] cursor-ew-resize',
              )}
              {...events(edge)}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                e.preventDefault()
                const next = trimClip(clip, edge, e.key === 'ArrowLeft' ? -0.1 : 0.1, doc.freeMain)
                onCommit(
                  normalizeEdit({
                    ...doc,
                    clips: doc.clips.map((c) => (c.id === clip.id ? next : c)),
                  }),
                )
              }}
            >
              <span className="h-1/3 w-0.5 rounded-full bg-foreground" />
            </Button>
          ))}
      </div>
    </ClipContextMenu>
  )
})
