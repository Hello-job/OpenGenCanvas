import {
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from 'react'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
import { createTimelineDraft } from '../store/timeline-draft'
import { ClipActionsContext, useI18n } from '../video-editor-context'
import type { EditClip, VideoEditDocument } from '../types'
import { clipDuration, isMainClip, normalizeEdit, trackId, trimClip } from '../utils/timeline'
import {
  insertTimelineTracks,
  moveTimelineClips,
  overlapsTrack,
} from '../utils/move-timeline-clips'
import { prepareClipMove, snapClipDelta } from '../utils/clip-drag'
import { measureTrackSlots } from '../components/timeline/timeline-track-drop'
import type { ClipGhost } from '../components/timeline/clip-drag-overlay'
import { useFrameCallback } from './use-frame-callback'

export type ClipDrag = {
  ghost?: ClipGhost
  guide?: number
  insertBefore?: string
  dropRow?: string
  moving?: Set<string>
  allowed?: boolean
  starts?: Map<string, number>
  placeholders?: { id: string; row: string; start: number; duration: number }[]
}

type Gesture = {
  x: number
  y: number
  scrollLeft: number
  scrollTop: number
  mode: 'move' | 'in' | 'out'
  doc: VideoEditDocument
  timeline: HTMLElement
  bounds?: DOMRect
  points: number[]
  move?: ReturnType<typeof prepareClipMove>
  slots?: ReturnType<typeof measureTrackSlots>
  items: ClipGhost['items']
  grabTime: number
  activated: boolean
  last?: ClipDrag
}

export function useClipGesture({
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
}: {
  clip: EditClip
  doc: VideoEditDocument
  multiple: boolean
  zoom: number
  time: number
  snapping: boolean
  disabled: boolean
  onSelect: (id: string) => void
  onCommit: (next: VideoEditDocument) => void
  onDrag: (next?: ClipDrag) => void
}) {
  const actions = useContext(ClipActionsContext)
  const { t } = useI18n()
  const toast = useNotifications()
  const gesture = useRef<Gesture | null>(null)
  const [preview, setPreview] = useState<EditClip | null>(null)
  const startGesture = (mode: Gesture['mode'], x: number, y: number, target: HTMLElement) => {
    const timeline = target.closest<HTMLElement>('[data-edit-timeline]')
    if (!timeline) return
    if (!multiple) onSelect(clip.id)
    const group = multiple ? doc.clips.filter((c) => actions?.selectedIds.includes(c.id)) : [clip]
    const move =
      mode === 'move'
        ? prepareClipMove(doc, group, actions?.linking ? actions.linked : undefined)
        : undefined
    const items: ClipGhost['items'] = []
    let grabTime = clip.start
    if (move) {
      for (const element of timeline.querySelectorAll<HTMLElement>('[data-edit-clip]')) {
        const id = element.dataset.editClip!
        if (!move.selected.has(id)) continue
        const bounds = element.getBoundingClientRect()
        const classes = [...element.classList].filter(
          (name) => name.startsWith('edit-clip-') && name !== 'edit-clip-selected',
        )
        items.push({ id, element, bounds, classes })
        if (id === clip.id) grabTime += (x - bounds.left) / zoom
      }
    }
    const peers = move?.remaining ?? doc.clips.filter((c) => c.id !== clip.id)
    gesture.current = {
      x,
      y,
      doc,
      mode,
      timeline,
      move,
      items,
      grabTime,
      activated: false,
      scrollLeft: timeline.scrollLeft,
      scrollTop: timeline.scrollTop,
      points: snapping
        ? [
            0,
            time,
            ...(doc.colorClips ?? []).flatMap((c) => [c.start, c.start + c.duration]),
            ...peers.flatMap((c) => [c.start, c.start + clipDuration(c)]),
          ]
        : [],
    }
  }
  const update = (x: number, y: number, commit: boolean) => {
    const active = gesture.current
    if (!active || active.doc !== doc || disabled) return
    const { timeline, mode, move, points } = active
    const scroll = timeline.scrollLeft - active.scrollLeft
    const dx = x - active.x + scroll
    const dy = y - active.y
    const delta = dx / zoom
    if (!move) {
      const edge = mode === 'in' ? clip.start : clip.start + clipDuration(clip)
      const { offset, guide } = snapClipDelta([edge], points, delta, 8 / zoom, -Infinity)
      const next = trimClip(clip, mode === 'in' ? 'in' : 'out', offset, doc.freeMain)
      const change = clipDuration(clip) - clipDuration(next)
      if (!commit) {
        // 磁吸主轨左裁时让手柄跟着指针，松手后主轨再合拢。
        setPreview(
          mode === 'in' && isMainClip(clip) && !doc.freeMain
            ? { ...next, start: clip.start + change }
            : next,
        )
        const actualEdge = mode === 'in' ? edge + change : edge - change
        const visibleGuide =
          guide !== undefined && Math.abs(guide - actualEdge) < 1e-6 ? guide : undefined
        if (active.last?.guide !== visibleGuide) {
          active.last = { guide: visibleGuide }
          onDrag(active.last)
        }
      } else if (Math.abs(dx) >= 2 && change !== 0) {
        if ((!isMainClip(next) || doc.freeMain) && overlapsTrack(doc.clips, next)) {
          toast.info(t('videoEditor.trackMoveBlocked'))
          return
        }
        onCommit(
          normalizeEdit({
            ...doc,
            clips: doc.clips.map((c) => (c.id === clip.id ? next : c)),
          }),
        )
      }
      return
    }
    if (!active.activated && Math.hypot(dx, dy) < 4) {
      if (commit && multiple) onSelect(clip.id)
      return
    }
    active.activated = true
    const bounds = (active.bounds ??= timeline.getBoundingClientRect())
    const outside =
      bounds.width > 0 &&
      (x < bounds.left + 92 || x > bounds.right || y < bounds.top || y > bounds.bottom)
    const vertical = dy + timeline.scrollTop - active.scrollTop
    const across = !outside && Math.abs(vertical) >= 8
    const onMain = !doc.freeMain && move.sources.size === 1 && move.sources.has('video')
    const { offset, guide: snapped } = snapClipDelta(
      [clip.start, clip.start + clipDuration(clip)],
      onMain && !across ? [] : points,
      delta,
      8 / zoom,
      move.minDelta,
    )
    if (across) active.slots ??= measureTrackSlots(timeline, move)
    let target = across ? active.slots?.(offset, y) : undefined
    // 自由主轨横向撞上相邻素材时，直接在主轨上方开一条新轨。
    if (
      !target &&
      doc.freeMain &&
      move.sources.size === 1 &&
      move.sources.has('video') &&
      !move.canPlace(offset)
    )
      target = { insertion: { before: 'video' } }
    const row = target && 'row' in target ? target.row : undefined
    const insertion = target && 'insertion' in target ? target.insertion : undefined
    const magnetic = !insertion && (row ? row === 'video' && !doc.freeMain : onMain)
    const missed = !target && Math.abs(vertical) >= 8 && Math.abs(vertical) > Math.abs(dx)
    const order =
      magnetic && !outside && !missed ? move.reorder(active.grabTime + delta) : undefined
    const allowed =
      !outside && !missed && (order?.allowed ?? (!!insertion || !!row || move.canPlace(offset)))
    if (commit) {
      if (outside || missed) return
      if (!allowed) {
        toast.info(t('videoEditor.trackMoveBlocked'))
        return
      }
      if (!insertion && !row && !order && offset === 0) return
      const next = insertion
        ? insertTimelineTracks(doc, move.ids, offset, insertion)
        : (order?.next ?? moveTimelineClips(doc, move.ids, offset, row))
      if (next !== doc) onCommit(next)
      return
    }
    const guide = allowed && !magnetic ? snapped : undefined
    // 位置高频变化时，只有浮层和占位框订阅它。换轨、换位才更新整条时间线。
    const position = {
      x: guide === undefined ? x - active.x : offset * zoom - scroll,
      y: dy,
      offset: order ? 0 : offset * zoom,
      allowed,
    }
    const last = active.last
    last?.ghost?.position.set(position)
    const starts = allowed ? order?.starts : undefined
    if (
      last &&
      last.allowed === allowed &&
      last.dropRow === row &&
      last.insertBefore === insertion?.before &&
      last.guide === guide &&
      last.starts === starts
    )
      return
    const draft: ClipDrag = {
      ghost: last?.ghost ?? {
        items: active.items,
        position: createTimelineDraft(position),
      },
      moving: move.selected,
      allowed,
      guide,
      dropRow: row,
      insertBefore: insertion?.before,
      starts,
      placeholders:
        allowed && !insertion
          ? move.group.map((c) => ({
              id: c.id,
              row: row ?? trackId(c),
              start: starts?.get(c.id) ?? c.start,
              duration: clipDuration(c),
            }))
          : undefined,
    }
    active.last = draft
    onDrag(draft)
  }

  const { schedule, cancel } = useFrameCallback((x: number, y: number) => update(x, y, false))
  const cancelDrag = useCallback(() => {
    if (!gesture.current) return
    cancel()
    gesture.current = null
    setPreview(null)
    onDrag()
  }, [cancel, onDrag])
  // 文档替换或片段卸载时一并清掉时间线上的占位和浮层。
  useLayoutEffect(() => cancelDrag, [cancelDrag, doc, disabled, zoom])
  const finishGesture = (e: PointerEvent<HTMLElement>) => {
    if (!gesture.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    update(e.clientX, e.clientY, true)
    cancelDrag()
    e.currentTarget.releasePointerCapture(e.pointerId)
  }
  return {
    gesture,
    preview,
    setPreview,
    startGesture,
    finishGesture,
    cancelDrag,
    schedule,
  }
}
