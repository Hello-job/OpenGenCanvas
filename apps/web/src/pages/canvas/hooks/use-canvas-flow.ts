import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from 'zustand'
import type { NodeChange } from '@xyflow/react'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import {
  createNodeProjection,
  type FlowNode,
  type FlowPresentation,
} from '@/pages/canvas/editor/flow-projection'
import type { CanvasNode } from '@/pages/canvas/editor/document'

export function useCanvasFlow(editor: CanvasEditor) {
  const resizing = useRef(new Set<string>())
  const [project] = useState(createNodeProjection)
  const [measurements, setMeasurements] = useState<
    Record<string, { width: number; height: number }>
  >({})
  const [positions, setPositions] = useState<Record<string, CanvasNode['position']>>({})
  const [resizes, setResizes] = useState<NonNullable<FlowPresentation['resizes']>>({})
  const selectedIds = useStore(editor.session, (s) => s.selectedIds)
  const writable = useStore(editor.session, (s) => s.writable)
  useEffect(() => {
    if (!writable) {
      setPositions({})
      setResizes({})
      resizing.current.clear()
    }
  }, [writable])
  const select = useCallback(
    (s: { nodes: CanvasNode[] }) =>
      project(s.nodes, { measurements, positions, resizes, selectedId: null, selectedIds }),
    [project, measurements, positions, resizes, selectedIds],
  )
  const nodes = useStore(editor.document, select)
  const onNodesChange = useCallback(
    (changes: NodeChange<FlowNode>[]) => {
      for (const change of changes)
        if (change.type === 'dimensions' && change.resizing !== undefined)
          resizing.current.add(change.id)
      setResizes((current) => {
        const next = { ...current }
        for (const change of changes) {
          if (change.type !== 'dimensions' || change.resizing === undefined) continue
          if (!change.resizing || !editor.canEditNode(change.id)) {
            delete next[change.id]
            continue
          }
          const node = editor.document.getState().nodes.find((node) => node.id === change.id)
          if (node?.type === 'group' && change.dimensions)
            next[change.id] = {
              position: current[change.id]?.position ?? node.position,
              size: change.dimensions,
            }
        }
        // Resize positions affect the frame only; dragging a group also moves its members.
        for (const change of changes)
          if (change.type === 'position' && change.position && next[change.id])
            next[change.id] = { ...next[change.id], position: change.position }
        return Object.keys(current).length || Object.keys(next).length ? next : current
      })
      const moved: Record<string, CanvasNode['position']> = {}
      const selection = new Set(editor.session.getState().selectedIds)
      let selectionChanged = false
      for (const change of changes) {
        if (change.type === 'dimensions' && change.dimensions) {
          const dimensions = change.dimensions
          setMeasurements((current) =>
            current[change.id]?.width === dimensions.width &&
            current[change.id]?.height === dimensions.height
              ? current
              : { ...current, [change.id]: dimensions },
          )
        }
        if (
          change.type === 'position' &&
          change.position &&
          !resizing.current.has(change.id) &&
          editor.canEditNode(change.id)
        ) {
          // Keyboard moves have no drag lifecycle. Commit those immediately.
          if (change.dragging === undefined) moved[change.id] = change.position
          else setPositions((current) => ({ ...current, [change.id]: change.position! }))
        }
        if (change.type === 'remove') editor.commands.removeNodes([change.id])
        if (change.type === 'select') {
          selectionChanged = true
          if (change.selected) selection.add(change.id)
          else selection.delete(change.id)
        }
      }
      for (const change of changes)
        if (change.type === 'dimensions' && change.resizing === false)
          resizing.current.delete(change.id)
      if (selectionChanged) editor.commands.selectMany([...selection])
      if (Object.keys(moved).length) editor.commands.moveMany(moved)
    },
    [editor],
  )
  const finishDrag = useCallback(
    (dragged: FlowNode[]) => {
      editor.commands.dropMany(
        Object.fromEntries(dragged.map((node) => [node.id, node.position])),
        measurements,
      )
      setPositions({})
    },
    [editor, measurements],
  )
  return useMemo(() => ({ nodes, onNodesChange, finishDrag }), [nodes, onNodesChange, finishDrag])
}
