import type { CanvasSaveController, SaveStatus } from '@/pages/canvas/editor/save-controller'
import { createContext, useContext } from 'react'
import { useStore } from 'zustand'
import type { createCanvasEditor } from '@/pages/canvas/editor/editor'

export const EditorContext = createContext<ReturnType<typeof createCanvasEditor> | null>(null)
export type DirectorEntry = {
  nodeId?: string
  navigate: (nodeId?: string) => void
}
export const DirectorEntryContext = createContext<DirectorEntry | undefined>(undefined)
export const ReferenceFocusContext = createContext<((id: string) => void) | undefined>(undefined)
export function useCanvasEditor() {
  const store = useContext(EditorContext)
  if (!store) throw new Error('Canvas editor is missing')
  return store
}
export function useCanvasNodeWritable(nodeId?: string) {
  const editor = useCanvasEditor()
  return useStore(editor.session, (state) => {
    const id = nodeId ?? state.selectedId
    return (
      state.writable &&
      (!state.collaboration ||
        (state.collaborationReady &&
          (!id ||
            !state.knownNodeIds.includes(id) ||
            state.locks.some(
              (l) =>
                l.nodeId === id &&
                l.sessionId === state.collaborationSession &&
                Date.parse(l.expiresAt) > Date.now(),
            ))))
    )
  })
}
export function useCanvasNodeLock(nodeId: string) {
  const editor = useCanvasEditor()
  return useStore(editor.session, (state) =>
    state.locks.find((l) => l.nodeId === nodeId && l.sessionId !== state.collaborationSession),
  )
}
export const OutputContext = createContext<
  (id: string, point: { x: number; y: number }, direction?: 'source' | 'target') => void
>(() => {})

export const PersistenceContext = createContext<{
  userId?: string
  controller: CanvasSaveController
  status: SaveStatus
} | null>(null)
