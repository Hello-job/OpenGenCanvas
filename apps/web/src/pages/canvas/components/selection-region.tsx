import { useEffect, useRef, useState } from 'react'
import { getNodesBounds, useStore, useStoreApi, ViewportPortal } from '@xyflow/react'
import { useShallow } from 'zustand/react/shallow'
import type { FlowNode } from '@/pages/canvas/editor/flow-projection'

type SelectionFrame = {
  ids: string[]
  left: number
  top: number
  right: number
  bottom: number
}

// Gesture presentation belongs to this mounted canvas, never the saved document or undo history.
export function SelectionRegion() {
  const flow = useStoreApi<FlowNode>()
  const current = useRef<SelectionFrame | null>(null)
  const [frame, setFrame] = useState<SelectionFrame | null>(null)
  useEffect(
    () =>
      flow.subscribe((state, previous) => {
        const retain = (next: SelectionFrame | null) => {
          current.current = next
          setFrame(next)
        }
        if (state.userSelectionActive && !previous.userSelectionActive) retain(null)
        if (previous.userSelectionActive && !state.userSelectionActive) {
          const rect = previous.userSelectionRect
          const nodes = [...state.nodeLookup.values()].filter((node) => node.selected)
          if (!rect || !nodes.length) {
            retain(null)
            return
          }
          const bounds = getNodesBounds(nodes)
          const [x, y, zoom] = previous.transform
          const left = (rect.x - x) / zoom
          const top = (rect.y - y) / zoom
          retain({
            ids: nodes.map((node) => node.id),
            left: bounds.x - left,
            top: bounds.y - top,
            right: left + rect.width / zoom - bounds.x - bounds.width,
            bottom: top + rect.height / zoom - bounds.y - bounds.height,
          })
        } else if (previous.nodesSelectionActive && !state.nodesSelectionActive) {
          retain(null)
        } else if (current.current) {
          const selected = [...state.nodeLookup.values()].filter((node) => node.selected)
          if (
            selected.length !== current.current.ids.length ||
            selected.some((node) => !current.current!.ids.includes(node.id))
          )
            retain(null)
        }
      }),
    [flow],
  )
  return frame ? <RetainedFrame frame={frame} /> : null
}

function RetainedFrame({ frame }: { frame: SelectionFrame }) {
  const bounds = useStore(
    useShallow((state) => {
      const nodes = frame.ids.flatMap((id) => {
        const node = state.nodeLookup.get(id)
        return node?.selected ? [node] : []
      })
      if (nodes.length !== frame.ids.length || state.userSelectionActive) return null
      return { ...getNodesBounds(nodes), zoom: state.transform[2] }
    }),
  )
  if (!bounds) return null
  return (
    <ViewportPortal>
      <div
        data-retained-selection
        aria-hidden="true"
        className="pointer-events-none absolute z-[3] border-dashed border-contrast/55 bg-contrast/5"
        style={{
          left: bounds.x - frame.left,
          top: bounds.y - frame.top,
          width: bounds.width + frame.left + frame.right,
          height: bounds.height + frame.top + frame.bottom,
          borderWidth: 1 / bounds.zoom,
          borderRadius: 8 / bounds.zoom,
        }}
      />
    </ViewportPortal>
  )
}
