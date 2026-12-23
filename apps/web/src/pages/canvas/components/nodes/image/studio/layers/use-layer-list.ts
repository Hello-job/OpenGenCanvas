import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { EditorElement } from '../document/types'

export function useLayerList(
  elements: EditorElement[],
  snapshot: () => void,
  moveLayerToIndex: (id: string, index: number) => void,
) {
  const layerListRef = useRef<HTMLUListElement | null>(null)

  const [layerScroll, setLayerScroll] = useState({
    canUp: false,
    canDown: false,
  })

  const [draggingLayerId, setDraggingLayerId] = useState<string | null>(null)

  const [dragOverLayerId, setDragOverLayerId] = useState<string | null>(null)

  const [dragLayerOffsetY, setDragLayerOffsetY] = useState(0)

  const layerDragRef = useRef<{
    startY: number
    moved: boolean
    reordered?: boolean
    pointerOffsetY: number
  } | null>(null)

  const layerPositionsRef = useRef<Map<string, DOMRect>>(new Map())

  const pendingLayerFlipRef = useRef(false)

  const captureLayerPositions = useCallback(() => {
    const list = layerListRef.current
    if (!list) return
    const next = new Map<string, DOMRect>()
    list.querySelectorAll<HTMLElement>('[data-layer-id]').forEach((item) => {
      const id = item.dataset.layerId
      if (id) next.set(id, item.getBoundingClientRect())
    })
    layerPositionsRef.current = next
  }, [])

  const playLayerReorderAnimation = useCallback(() => {
    const list = layerListRef.current
    if (!list) return
    const prev = layerPositionsRef.current
    if (prev.size === 0) return
    list.querySelectorAll<HTMLElement>('[data-layer-id]').forEach((item) => {
      const id = item.dataset.layerId
      if (id && id === draggingLayerId) return
      if (!id) return
      const prevRect = prev.get(id)
      if (!prevRect) return
      const nextRect = item.getBoundingClientRect()
      const dx = prevRect.left - nextRect.left
      const dy = prevRect.top - nextRect.top
      if (dx === 0 && dy === 0) return
      item.style.transition = 'transform 0s'
      item.style.transform = `translate(${dx}px, ${dy}px)`
      requestAnimationFrame(() => {
        item.style.transition = 'transform 200ms ease'
        item.style.transform = 'translate(0, 0)'
      })
      window.setTimeout(() => {
        item.style.transition = ''
      }, 220)
    })
    layerPositionsRef.current = new Map()
  }, [draggingLayerId])

  useLayoutEffect(() => {
    if (!pendingLayerFlipRef.current) return
    pendingLayerFlipRef.current = false
    playLayerReorderAnimation()
  }, [elements, playLayerReorderAnimation])

  useEffect(() => {
    const el = layerListRef.current
    if (!el) return
    const update = () => {
      const canUp = el.scrollTop > 0
      const canDown = el.scrollTop + el.clientHeight < el.scrollHeight - 1
      setLayerScroll({ canUp, canDown })
    }
    update()
    el.addEventListener('scroll', update)
    return () => el.removeEventListener('scroll', update)
  }, [elements])

  function dragStart(event: React.PointerEvent<HTMLButtonElement>, id: string) {
    if (event.button !== 0) return
    event.preventDefault()
    setDraggingLayerId(id)
    setDragOverLayerId(id)
    setDragLayerOffsetY(0)
    layerDragRef.current = {
      startY: event.clientY,
      moved: false,
      pointerOffsetY: event.clientY - event.currentTarget.getBoundingClientRect().top,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function dragMove(event: React.PointerEvent<HTMLUListElement>) {
    const drag = layerDragRef.current
    if (!draggingLayerId || !drag) return
    if (!drag.moved && Math.abs(event.clientY - drag.startY) <= 4) return
    drag.moved = true
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-layer-id]'))
    const dragged = items.find((item) => item.dataset.layerId === draggingLayerId)
    const top = dragged && dragged.getBoundingClientRect().top - dragLayerOffsetY
    setDragLayerOffsetY(
      top === undefined ? event.clientY - drag.startY : event.clientY - top - drag.pointerOffsetY,
    )
    const over =
      items.find((item) => {
        const rect = item.getBoundingClientRect()
        return event.clientY <= rect.top + rect.height / 2
      }) ?? items.at(-1)
    const id = over?.dataset.layerId
    if (!id || id === dragOverLayerId) return
    setDragOverLayerId(id)
    if (id !== draggingLayerId) {
      if (!drag.reordered) snapshot()
      captureLayerPositions()
      pendingLayerFlipRef.current = true
      moveLayerToIndex(
        draggingLayerId,
        elements.findIndex((el) => el.id === id),
      )
      drag.reordered = true
    }
  }
  function dragEnd() {
    setDraggingLayerId(null)
    setDragOverLayerId(null)
    setDragLayerOffsetY(0)
  }

  function wasDragClick(event: React.MouseEvent) {
    const moved = event.detail > 0 && Boolean(layerDragRef.current?.moved)
    layerDragRef.current = null
    return moved
  }
  return {
    wasDragClick,
    layerListRef,
    layerScroll,
    draggingLayerId,
    dragOverLayerId,
    dragLayerOffsetY,
    dragStart,
    dragMove,
    dragEnd,
  }
}
