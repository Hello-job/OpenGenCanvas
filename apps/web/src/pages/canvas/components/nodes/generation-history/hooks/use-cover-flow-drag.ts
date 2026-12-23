import { animate, useMotionValue, useReducedMotion } from 'motion/react'
import { useEffect, useRef, type PointerEvent, type MouseEvent } from 'react'
import { resolveCoverFlowDragPosition } from '../utils/cover-flow-drag'

type DragSession = {
  pointerId: number
  startX: number
  startY: number
  startPosition: number
  selectedIndex: number
  spacing: number
  moved: boolean
}

export function useCoverFlowDrag(
  activeIndex: number,
  count: number,
  onSelect: (index: number) => void,
) {
  const position = useMotionValue(activeIndex)
  const reduceMotion = useReducedMotion()
  const session = useRef<DragSession | null>(null)
  const suppressClick = useRef(false)
  const animation = useRef<{ stop: () => void } | null>(null)

  useEffect(
    () => () => {
      animation.current?.stop()
      session.current = null
    },
    [],
  )

  useEffect(() => {
    if (session.current) return
    animation.current = animate(
      position,
      activeIndex,
      reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 30 },
    )
    return () => animation.current?.stop()
  }, [activeIndex, position, reduceMotion])

  const finish = (event: PointerEvent<HTMLDivElement>, cancelled = false) => {
    const drag = session.current
    if (!drag || drag.pointerId !== event.pointerId) return
    session.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId)
    let target = activeIndex
    if (drag.moved) target = Math.round(cancelled ? drag.startPosition : position.get())
    target = Math.max(0, Math.min(count - 1, target))
    if (target !== drag.selectedIndex) onSelect(target)
    animation.current?.stop()
    animation.current = animate(
      position,
      target,
      reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 260, damping: 30 },
    )
  }

  return {
    position,
    onPointerDownCapture: (event: PointerEvent<HTMLDivElement>) => {
      if (event.isPrimary) suppressClick.current = false
    },
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 || !event.isPrimary || count < 2) return
      animation.current?.stop()
      session.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startPosition: position.get(),
        selectedIndex: activeIndex,
        spacing: Math.max(48, event.currentTarget.clientWidth * 0.72 * 0.24),
        moved: false,
      }
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      const drag = session.current
      if (!drag || drag.pointerId !== event.pointerId) return
      const offsetX = event.clientX - drag.startX
      const offsetY = event.clientY - drag.startY
      if (!drag.moved) {
        if (Math.max(Math.abs(offsetX), Math.abs(offsetY)) < 6) return
        if (Math.abs(offsetY) > Math.abs(offsetX)) {
          finish(event, true)
          return
        }
        drag.moved = true
        suppressClick.current = true
        event.currentTarget.setPointerCapture(event.pointerId)
      }
      const nextPosition = resolveCoverFlowDragPosition(
        drag.startPosition,
        count,
        offsetX,
        drag.spacing,
      )
      position.set(nextPosition)
      const nearestIndex = Math.round(nextPosition)
      if (nearestIndex !== drag.selectedIndex) {
        drag.selectedIndex = nearestIndex
        onSelect(nearestIndex)
      }
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => finish(event),
    onPointerLeave: (event: PointerEvent<HTMLDivElement>) => {
      if (session.current && !session.current.moved) finish(event)
    },
    onPointerCancel: (event: PointerEvent<HTMLDivElement>) => finish(event, true),
    onLostPointerCapture: (event: PointerEvent<HTMLDivElement>) => finish(event, true),
    onClickCapture: (event: MouseEvent<HTMLDivElement>) => {
      if (!suppressClick.current || event.detail === 0) return
      event.preventDefault()
      event.stopPropagation()
    },
  }
}
