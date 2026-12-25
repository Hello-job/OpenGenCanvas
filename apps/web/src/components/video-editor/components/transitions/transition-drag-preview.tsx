import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { TransitionIcon } from '../workspace/edit-workspace'

export function TransitionDragPreview({
  start,
  poster,
  label,
  zoom,
}: {
  start: { x: number; y: number; width: number }
  poster: string
  label: string
  zoom: number
}) {
  const [point, setPoint] = useState({
    x: start.x,
    y: start.y,
    timeline: false,
  })
  useEffect(() => {
    const move = (event: DragEvent) =>
      setPoint({
        x: event.clientX,
        y: event.clientY,
        timeline:
          event.target instanceof Element && Boolean(event.target.closest('[data-edit-timeline]')),
      })
    window.addEventListener('dragover', move, true)
    return () => window.removeEventListener('dragover', move, true)
  }, [])
  return createPortal(
    <div
      aria-hidden="true"
      className="pointer-events-none fixed z-[1610] -translate-x-1/2 -translate-y-1/2 text-[0.8125rem] text-white"
      style={{
        left: point.x,
        top: point.y,
        width: point.timeline ? Math.max(24, zoom * 2) : start.width,
      }}
    >
      {point.timeline ? (
        <div className="grid h-12 place-items-center rounded-[4px] border border-white bg-black/40">
          <TransitionIcon className="size-4" />
        </div>
      ) : (
        <>
          <img
            alt=""
            src={poster}
            className="aspect-video w-full rounded-2xl border border-border object-cover"
          />
          <span className="mt-2 block px-1 drop-shadow">{label}</span>
        </>
      )}
    </div>,
    document.body,
  )
}
