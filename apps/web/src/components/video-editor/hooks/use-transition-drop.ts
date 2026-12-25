import { useEffect, useState, type DragEvent } from 'react'
import { clipHidden, trackId } from '../utils/timeline'
import { EDIT_TRANSITIONS } from '../types'
import type { TransitionSeam } from '../utils/transition-seams'
import {
  moveTransitionDragType,
  transitionDragType,
  type TransitionEditing,
} from './use-transition-editing'

export function useTransitionDrop(editing: TransitionEditing | undefined, zoom: number) {
  const [target, setTarget] = useState<string>()
  useEffect(() => {
    if (!target) return
    const clear = () => setTarget(undefined)
    window.addEventListener('dragend', clear)
    return () => window.removeEventListener('dragend', clear)
  }, [target])
  const handle = (event: DragEvent<HTMLElement>) => {
    const data = event.dataTransfer
    const moving = data.types.includes(moveTransitionDragType)
    if (!editing || editing.disabled || (!moving && !data.types.includes(transitionDragType)))
      return
    event.preventDefault()
    event.stopPropagation()
    const timeline = event.currentTarget
    const bounds = timeline.getBoundingClientRect()
    const rows = new Map(
      Array.from(timeline.querySelectorAll<HTMLElement>('[data-edit-track]'), (row) => [
        row.dataset.editTrack,
        row.getBoundingClientRect(),
      ]),
    )
    // 和参考编辑器一样，按指针到可见接缝线段的距离吸附，轨道之间也能投放。
    let distance = 32,
      nearest: TransitionSeam | undefined
    for (const seam of editing.seams) {
      if (clipHidden(editing.display, seam.right)) continue
      if (moving && seam.right.transition) continue
      const row = rows.get(trackId(seam.right))
      if (!row) continue
      const x = row.left + seam.time * zoom
      const top = Math.max(row.top, bounds.top),
        bottom = Math.min(row.bottom, bounds.bottom)
      if (x < bounds.left + 92 || x > bounds.right || bottom < top) continue
      const delta = Math.hypot(
        x - event.clientX,
        Math.max(0, top - event.clientY, event.clientY - bottom),
      )
      if (delta <= distance) {
        nearest = seam
        distance = delta
      }
    }
    data.dropEffect = 'none'
    if (nearest) data.dropEffect = moving ? 'move' : 'copy'
    if (event.type === 'dragover') {
      setTarget(nearest?.right.id)
      return
    }
    setTarget(undefined)
    if (moving && nearest) {
      editing.move(data.getData(moveTransitionDragType), nearest.right.id)
      return
    }
    const kind = EDIT_TRANSITIONS.find((k) => k === data.getData(transitionDragType))
    if (nearest && kind) editing.apply(kind, false, nearest)
  }
  return {
    target,
    handlers: {
      onDragOverCapture: handle,
      onDropCapture: handle,
      onDragLeave: (e: DragEvent<HTMLElement>) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)))
          setTarget(undefined)
      },
    },
  }
}
