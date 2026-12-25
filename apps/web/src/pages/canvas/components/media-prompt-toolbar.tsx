import { NodeToolbar, Position, useStore } from '@xyflow/react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '@openmera/ui/lib/utils'

// React Flow positions the toolbar below the node without measuring its content.
// Flip above the node when possible, leaving room for its own action bar.
export function promptOffset(
  width: number,
  height: number,
  center: number,
  top: number,
  bottom: number,
  panelHeight: number,
) {
  const edge = 342
  const x = Math.min(width - edge, Math.max(edge, center)) - center
  const below = bottom + 12
  const above = top - 78 - panelHeight
  const lastTop = height - 88 - panelHeight
  const y = below > lastTop && above >= 68 ? above : Math.max(68, Math.min(lastTop, below))
  return `${x}px ${y - below}px`
}

export function MediaPromptToolbar({
  id,
  video,
  children,
}: {
  id: string
  video: boolean
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [panelHeight, setPanelHeight] = useState(0)
  useLayoutEffect(() => {
    const panel = ref.current
    if (!panel) return
    const measure = () => setPanelHeight(panel.offsetHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(panel)
    return () => observer.disconnect()
  }, [])
  const translate = useStore(({ transform: [x, y, zoom], nodeLookup, width, height }) => {
    const node = nodeLookup.get(id)
    if (!node || width < 768) return undefined
    const location = node.internals.positionAbsolute
    const center = x + (location.x + (node.measured.width ?? node.width ?? 0) / 2) * zoom
    const top = y + location.y * zoom
    const bottom = top + (node.measured.height ?? node.height ?? 0) * zoom
    return promptOffset(width, height, center, top, bottom, panelHeight)
  })
  return (
    <NodeToolbar
      isVisible
      position={Position.Bottom}
      offset={12}
      className="max-md:bottom-32 max-md:left-1/2 max-md:-translate-x-1/2 max-md:transform-none!"
      style={{ translate }}
    >
      <div
        ref={ref}
        className={cn(
          'nodrag nopan nowheel shadow-panel',
          video
            ? 'rounded-dialog'
            : 'max-h-[calc(100dvh-156px)] overflow-y-auto overscroll-contain rounded-[var(--radius-content)]',
        )}
      >
        {children}
      </div>
    </NodeToolbar>
  )
}
