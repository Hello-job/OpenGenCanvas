import { useLayoutEffect, useRef, type PointerEvent } from 'react'
import { Palette } from 'lucide-react'
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
} from '@/components/video-editor/components/controls/context-menu'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'
import { MIN_CLIP_DURATION, clipDuration } from '../../utils/timeline'
import { measureTrackGaps } from '../timeline/timeline-track-drop'
import type { ClipDrag } from '../../hooks/use-clip-gesture'
import { createTimelineDraft } from '../../store/timeline-draft'
import { snapClipDelta } from '../../utils/clip-drag'
import type { ColorClip, VideoEditDocument } from '../../types'
import type { ColorEditing } from '../../hooks/use-color-track'
import { useI18n } from '../../video-editor-context'
import { useFrameCallback } from '../../hooks/use-frame-callback'

export function ColorTrackClip({
  clip,
  editing,
  shift,
  onDrag,
  moving,
  zoom,
  end,
  neighbors,
  doc,
  time,
  snapping,
}: {
  clip: ColorClip
  editing: ColorEditing
  shift?: number
  moving?: boolean
  onDrag: (drag?: ClipDrag) => void
  zoom: number
  end: number
  neighbors: ColorClip[]
  doc: VideoEditDocument
  time: number
  snapping: boolean
}) {
  const { t } = useI18n()
  const drag = useRef<
    | {
        x: number
        y: number
        clip: ColorClip
        points: number[]
        edge?: string
        timeline: HTMLElement
        scrollLeft: number
        scrollTop: number
        bounds: DOMRect
        locate?: ReturnType<typeof measureTrackGaps>
        last?: ClipDrag
      }
    | undefined
  >(undefined)

  const active = editing.selected?.id === clip.id
  const name = clip.name || t('videoEditor.gradeLayer')
  const move = (target: HTMLButtonElement, x: number, y: number, preview: boolean) => {
    const start = drag.current
    if (!start) return
    const c = start.clip
    const scroll = start.timeline.scrollLeft - start.scrollLeft
    const dx = x - start.x + scroll
    const dy = y - start.y
    const edges = [c.start, c.start + c.duration]
    if (start.edge === 'left') edges.pop()
    if (start.edge === 'right') edges.shift()
    const { offset: delta, guide } = snapClipDelta(
      edges,
      start.points,
      dx / zoom,
      8 / zoom,
      start.edge ? -Infinity : -c.start,
    )
    if (!start.edge) {
      if (!start.last && Math.hypot(dx, dy) < 4) return
      const { bounds, timeline } = start
      const allowed =
        x >= bounds.left + 92 && x <= bounds.right && y >= bounds.top && y <= bounds.bottom
      const vertical = Math.abs(dy + timeline.scrollTop - start.scrollTop) >= 8
      const nextStart = c.start + delta
      let row = c.trackId
      let before: string | undefined
      let swap: string | undefined
      if (vertical) {
        start.locate ??= measureTrackGaps(timeline, false)
        const slot = start.locate(y)
        if (slot.middle?.kind === 'color') row = slot.middle.id
        else before = slot.before
      }
      const occupied = doc.colorClips?.some(
        (other) =>
          other.id !== c.id &&
          other.trackId === row &&
          other.start < nextStart + c.duration - 1e-6 &&
          other.start + other.duration > nextStart + 1e-6,
      )
      if (occupied && !before) {
        if (row !== c.trackId && Math.abs(dx) < 4) {
          // 保留原有的纯纵向调色轨换层手势。
          swap = row
          const i = editing.trackIds.indexOf(row)
          before =
            editing.trackIds.indexOf(c.trackId) < i ? row : (editing.trackIds[i - 1] ?? 'video')
        } else before = start.locate?.(y).before ?? c.trackId
      }
      if (!preview) {
        if (!allowed) return
        if (swap) editing.reorderTrack(c.trackId, swap)
        else if (before || row !== c.trackId || delta !== 0)
          editing.move({ ...c, start: nextStart, trackId: before ? c.trackId : row }, before)
        return
      }
      const last = start.last
      const position = {
        x: delta * zoom - scroll,
        y: dy,
        offset: delta * zoom,
        allowed,
      }
      last?.ghost?.position.set(position)
      if (
        last &&
        last.allowed === allowed &&
        last.dropRow === row &&
        last.insertBefore === before &&
        last.guide === guide
      )
        return
      start.last = {
        moving: new Set([c.id]),
        allowed,
        guide: allowed ? guide : undefined,
        insertBefore: allowed ? before : undefined,
        dropRow: allowed ? row : undefined,
        ghost: last?.ghost ?? {
          items: [
            {
              id: c.id,
              element: target,
              bounds: target.getBoundingClientRect(),
              classes: ['bg-violet-500/60', 'text-violet-100', 'gap-1', 'text-xs'],
            },
          ],
          position: createTimelineDraft(position),
        },
        placeholders:
          allowed && !before
            ? [{ id: c.id, row, start: c.start, duration: c.duration }]
            : undefined,
      }
      onDrag(start.last)
      return
    }
    const left = Math.max(
      0,
      ...neighbors
        .filter((n) => n.id !== c.id && n.start < c.start)
        .map((n) => n.start + n.duration),
    )
    const right = Math.min(
      end,
      ...neighbors.filter((n) => n.id !== c.id && n.start > c.start).map((n) => n.start),
    )
    let a = c.start,
      b = c.start + c.duration
    if (start.edge === 'left') a = Math.min(b - MIN_CLIP_DURATION, Math.max(left, a + delta))
    else b = Math.max(a + MIN_CLIP_DURATION, Math.min(right, b + delta))
    if (dx === 0 || (a === c.start && b === c.start + c.duration)) editing.cancel()
    else editing.update({ ...c, start: a, duration: b - a }, preview)
  }
  const frame = useFrameCallback((target: HTMLButtonElement, x: number, y: number) =>
    move(target, x, y, true),
  )
  // 删除片段会卸载捕获指针的按钮，此时不能依赖 lostpointercapture 清理父级浮层。
  useLayoutEffect(
    () => () => {
      if (drag.current?.last) onDrag()
    },
    [onDrag],
  )
  const clearDrag = () => {
    frame.cancel()
    drag.current = undefined
    onDrag()
  }
  const cancelDrag = () => {
    if (!drag.current) return
    clearDrag()
    editing.cancel()
  }
  const finishDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (!drag.current) return
    move(event.currentTarget, event.clientX, event.clientY, false)
    clearDrag()
  }
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild disabled={editing.disabled}>
        <Button
          variant="ghost"
          data-color-clip={clip.id}
          aria-label={name}
          aria-pressed={active}
          disabled={editing.disabled}
          className={cn(
            'absolute inset-y-0 h-full touch-none justify-start gap-1 overflow-hidden rounded-control bg-violet-500/30 px-3 text-xs font-normal text-violet-100 hover:bg-violet-500/40',
            active && 'ring-1 ring-inset ring-white',
            moving && 'opacity-0',
          )}
          style={{
            left: clip.start * zoom,
            transform: shift ? `translate3d(${shift}px,0,0)` : undefined,
            width: Math.max(2, clip.duration * zoom),
          }}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
          onKeyDown={(e) => {
            if (e.key === 'Escape' && drag.current) {
              e.preventDefault()
              e.stopPropagation()
              cancelDrag()
              return
            }
            if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
            e.preventDefault()
            e.stopPropagation()
            const step = e.key === 'ArrowUp' ? 1 : -1
            const destination = editing.trackIds[editing.trackIds.indexOf(clip.trackId) + step]
            if (!destination) return
            editing.reorderTrack(clip.trackId, destination)
            const button = e.currentTarget
            requestAnimationFrame(() => button.focus({ preventScroll: true }))
          }}
          onClick={(e) => {
            if (e.detail === 0) editing.focus(clip)
          }}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            editing.focus(clip)
            e.currentTarget.setPointerCapture(e.pointerId)
            const timeline = e.currentTarget.closest<HTMLElement>('[data-edit-timeline]')!
            drag.current = {
              timeline,
              scrollLeft: timeline.scrollLeft,
              scrollTop: timeline.scrollTop,
              bounds: timeline.getBoundingClientRect(),
              x: e.clientX,
              y: e.clientY,
              points: snapping
                ? [
                    0,
                    time,
                    ...doc.clips.flatMap((c) => [c.start, c.start + clipDuration(c)]),
                    ...(doc.colorClips ?? [])
                      .filter((c) => c.id !== clip.id)
                      .flatMap((c) => [c.start, c.start + c.duration]),
                  ]
                : [],
              clip,
              edge: (e.target as HTMLElement).dataset.edge,
            }
          }}
          onPointerMove={(e) => {
            if (drag.current) frame.schedule(e.currentTarget, e.clientX, e.clientY)
          }}
          onPointerUp={finishDrag}
          onPointerCancel={cancelDrag}
          onLostPointerCapture={cancelDrag}
        >
          <Palette className="size-3 shrink-0" />
          <span className="truncate">{name}</span>
          {active &&
            (['left', 'right'] as const).map((edge) => (
              <span
                key={edge}
                data-edge={edge}
                style={{ [edge]: 0 }}
                className="absolute inset-y-0 grid w-3 cursor-ew-resize place-items-center after:h-4 after:w-0.5 after:rounded-full after:bg-white"
              />
            ))}
        </Button>
      </ContextMenuTrigger>
      <ContextMenuContent className="video-editor z-[1610]">
        <ContextMenuItem disabled={!editing.canSplit(clip)} onSelect={() => editing.split(clip)}>
          {t('videoEditor.splitGrade')}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => editing.copy(clip)}>
          {t('videoEditor.copyClip')}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => editing.copy(clip, true)}>
          {t('videoEditor.cutClip')}
        </ContextMenuItem>
        <ContextMenuItem disabled={!editing.paste} onSelect={editing.paste}>
          {t('videoEditor.pasteClip')}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => editing.duplicate(clip)}>
          {t('videoEditor.duplicate')}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => editing.remove(clip)}>
          {t('videoEditor.delete')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}
