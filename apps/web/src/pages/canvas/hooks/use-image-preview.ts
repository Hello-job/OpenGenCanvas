import { useCallback, useEffect, useRef, useState } from 'react'

// Preview gestures are ephemeral and never enter canvas history or persistence.
export function useImagePreview() {
  const stage = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const view = useRef({ scale: 1, x: 0, y: 0 })
  const [state, setState] = useState({ scale: 1, x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ id: number; x: number; y: number; left: number; top: number } | null>(null)
  const update = useCallback((next: { scale: number; x: number; y: number }) => {
    const box = stage.current?.getBoundingClientRect(),
      media = image.current
    if (box && media) {
      const x = Math.abs(media.clientWidth * next.scale - box.width) / 2
      const y = Math.abs(media.clientHeight * next.scale - box.height) / 2
      next = { ...next, x: Math.max(-x, Math.min(x, next.x)), y: Math.max(-y, Math.min(y, next.y)) }
    }
    const current = view.current
    if (current.scale === next.scale && current.x === next.x && current.y === next.y) return
    view.current = next
    setState(next)
  }, [])
  const zoom = useCallback(
    (delta: number, x = 0, y = 0) => {
      const current = view.current
      const scale = Math.max(0.5, Math.min(5, Number((current.scale + delta).toFixed(2))))
      const ratio = scale / current.scale
      update({ scale, x: x - (x - current.x) * ratio, y: y - (y - current.y) * ratio })
    },
    [update],
  )
  useEffect(() => {
    const element = stage.current
    if (!element) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (event.ctrlKey || event.metaKey) {
        const rect = element.getBoundingClientRect()
        zoom(
          event.deltaY > 0 ? -0.12 : 0.12,
          event.clientX - rect.left - rect.width / 2,
          event.clientY - rect.top - rect.height / 2,
        )
      } else
        update({
          ...view.current,
          x: view.current.x - event.deltaX,
          y: view.current.y - event.deltaY,
        })
    }
    const observer = new ResizeObserver(() => update(view.current))
    observer.observe(element)
    element.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      element.removeEventListener('wheel', wheel)
    }
  }, [update, zoom])
  return {
    stage,
    image,
    state,
    dragging,
    zoom,
    reset: () => {
      drag.current = null
      setDragging(false)
      update({ scale: 1, x: 0, y: 0 })
    },
    gestures: {
      onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = {
          id: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          left: view.current.x,
          top: view.current.y,
        }
        setDragging(true)
      },
      onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
        const start = drag.current
        if (!start || start.id !== event.pointerId) return
        update({
          ...view.current,
          x: start.left + event.clientX - start.x,
          y: start.top + event.clientY - start.y,
        })
      },
      onPointerUp: () => {
        drag.current = null
        setDragging(false)
      },
      onPointerCancel: () => {
        drag.current = null
        setDragging(false)
      },
    },
  }
}
