import { useSyncExternalStore } from 'react'
import type { ClipGhost } from './clip-drag-overlay'

export function ClipPlaceholder({
  position,
  item,
  zoom,
}: {
  position: ClipGhost['position']
  item: { id: string; start: number; duration: number }
  zoom: number
}) {
  const offset = useSyncExternalStore(position.subscribe, () => position.getSnapshot().offset)
  return (
    <div
      data-clip-placeholder={item.id}
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 rounded-control border border-dashed border-foreground/70 bg-foreground/10 before:absolute before:-inset-y-1 before:left-0 before:w-0.5 before:bg-foreground"
      style={{
        left: item.start * zoom,
        width: Math.max(6, item.duration * zoom),
        transform: `translate3d(${offset}px,0,0)`,
      }}
    />
  )
}
