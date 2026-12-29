import { memo, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import type { TimelineDraft } from '../../store/timeline-draft'
import { cn } from '@opengencanvas/ui/lib/utils'

export type ClipGhost = {
  items: {
    id: string
    element: HTMLElement
    bounds: DOMRect
    classes: string[]
  }[]
  position: TimelineDraft<{
    x: number
    y: number
    offset: number
    allowed: boolean
  }>
}

const ClipSnapshot = memo(function ClipSnapshot({ item }: { item: ClipGhost['items'][number] }) {
  const ref = useRef<HTMLDivElement>(null)
  const { element, bounds } = item
  useLayoutEffect(() => {
    // 只复制已显示的媒体层，避免另挂一套交互控件或再次请求波形。
    const content = element.querySelector('.edit-clip-content') ?? element
    const snapshot = ref.current!
    snapshot.replaceChildren(...Array.from(content.childNodes, (node) => node.cloneNode(true)))
    snapshot.querySelectorAll('[data-edge]').forEach((edge) => edge.remove())
    const original = content.querySelectorAll('canvas')
    snapshot.querySelectorAll('canvas').forEach((canvas, i) => {
      canvas.getContext('2d')?.drawImage(original[i], 0, 0)
    })
  }, [element])
  return (
    <div
      ref={ref}
      className={cn(
        'edit-clip absolute flex items-center justify-center overflow-hidden rounded-control text-sm shadow-dropdown',
        item.classes,
      )}
      style={{
        left: bounds.left,
        top: bounds.top,
        width: bounds.width,
        height: bounds.height,
      }}
    />
  )
})

export function ClipDragOverlay({ ghost }: { ghost: ClipGhost }) {
  const { x, y, allowed } = useSyncExternalStore(
    ghost.position.subscribe,
    ghost.position.getSnapshot,
  )
  return createPortal(
    <div
      aria-hidden="true"
      data-clip-ghost
      data-drop-allowed={allowed}
      className="video-editor pointer-events-none fixed inset-0 z-[1610]"
      style={{ transform: `translate3d(${x}px,${y - 4}px,0)` }}
    >
      {ghost.items.map((item) => (
        <ClipSnapshot key={item.id} item={item} />
      ))}
    </div>,
    document.body,
  )
}
