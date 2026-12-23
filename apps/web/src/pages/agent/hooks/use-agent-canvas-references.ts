import { useContext, useMemo } from 'react'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import { EditorContext, ReferenceFocusContext } from '@/pages/canvas/components/context'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { CanvasResourceReference } from '@/pages/agent/open-ai-canvas/types'

const emptyDocument = createStore(() => ({ nodes: [] as CanvasNode[] }))
export function useAgentCanvasReferences() {
  const editor = useContext(EditorContext)
  const onFocusNode = useContext(ReferenceFocusContext)
  const nodes = useStore(editor?.document ?? emptyDocument, (state) => state.nodes)
  const references = useMemo<CanvasResourceReference[]>(
    () =>
      nodes.map((node) => ({
        id: node.id,
        nodeId: node.id,
        sourceType: node.type,
        kind: ['image', 'video', 'audio'].includes(node.type)
          ? (node.type as 'image' | 'video' | 'audio')
          : 'text',
        title: node.name,
        label: node.name,
        active: true,
        previewUrl: node.data.result?.contentType.startsWith('image/')
          ? node.data.result.url
          : undefined,
      })),
    [nodes],
  )
  return { references, onFocusNode }
}
