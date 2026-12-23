import { useContext } from 'react'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { EditorContext, ReferenceFocusContext } from '@/pages/canvas/components/context'
import type { CanvasNode } from '@/pages/canvas/editor/document'

const emptyDocument = createStore(() => ({ nodes: [] as CanvasNode[] }))

export function useAgentCanvasReferences() {
  const editor = useContext(EditorContext)
  const onFocusNode = useContext(ReferenceFocusContext)
  const nodes = useStore(editor?.document ?? emptyDocument, (state) => state.nodes)
  return { nodes, onFocusNode }
}
