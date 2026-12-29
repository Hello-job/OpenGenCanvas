import { useContext, useRef, useState, type PointerEvent } from 'react'
import { capturePointer, releasePointer } from '@opengencanvas/ui/lib/beui/touch'
import { ClipActionsContext } from '../video-editor-context'

export function useClipMarquee(
  onSelect: (id: string) => void,
  disabled: boolean,
  seek: (x: number, element: HTMLElement) => void,
) {
  const actions = useContext(ClipActionsContext)
  const origin = useRef<
    | {
        x: number
        y: number
        pointer: number
        ids: string[]
        row?: HTMLElement
        moved: boolean
      }
    | undefined
  >(undefined)
  const [rect, setRect] = useState<{
    left: number
    top: number
    width: number
    height: number
  }>()
  const clear = () => {
    origin.current = undefined
    setRect(undefined)
  }
  const update = (e: PointerEvent<HTMLDivElement>, end: boolean) => {
    const start = origin.current
    if (!start || start.pointer !== e.pointerId || !actions) return
    const left = Math.min(start.x, e.clientX),
      right = Math.max(start.x, e.clientX),
      top = Math.min(start.y, e.clientY),
      bottom = Math.max(start.y, e.clientY)
    if (right - left > 3 || bottom - top > 3 || start.moved) {
      start.moved = true
      const bounds = e.currentTarget.getBoundingClientRect()
      if (!end)
        setRect({
          left: left - bounds.left,
          top: top - bounds.top,
          width: right - left,
          height: bottom - top,
        })
      const ids = new Set(start.ids)
      for (const node of e.currentTarget.querySelectorAll<HTMLElement>('[data-edit-clip]')) {
        const box = node.getBoundingClientRect()
        if (box.left <= right && box.right >= left && box.top <= bottom && box.bottom >= top)
          ids.add(node.dataset.editClip!)
      }
      actions.setSelection([...ids])
    }
    if (end) {
      if (!start.moved && start.row) seek(e.clientX, start.row)
      clear()
      releasePointer(e.currentTarget, e.pointerId)
    }
  }
  return {
    rect,
    events: {
      onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
        if (disabled || !actions || e.button !== 0 || !(e.target instanceof Element)) return
        const row = e.target.closest<HTMLElement>(
          '[data-edit-track-background],[data-edit-track-empty]',
        )
        if (!row) return
        const additive = e.ctrlKey || e.metaKey || e.shiftKey
        const ids = additive ? actions.selectedIds : []
        onSelect('')
        actions.setSelection(ids)
        e.currentTarget.closest<HTMLElement>('[data-edit-timeline]')?.focus({ preventScroll: true })
        origin.current = {
          x: e.clientX,
          y: e.clientY,
          pointer: e.pointerId,
          ids,
          moved: false,
          row: additive ? undefined : row,
        }
        capturePointer(e.currentTarget, e.pointerId)
      },
      onPointerMove: (e: PointerEvent<HTMLDivElement>) => update(e, false),
      onPointerUp: (e: PointerEvent<HTMLDivElement>) => update(e, true),
      onPointerCancel: clear,
      onLostPointerCapture: clear,
    },
  }
}
