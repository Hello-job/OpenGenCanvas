import { useStore } from 'zustand'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { ImageOperationWorkspace } from '../operation-workspace'
import { LayerEditor } from './editor'
export default function LayerWorkspace(props: ToolWorkspaceProps) {
  const editor = useCanvasEditor()
  const doc = useStore(
    editor.document,
    (s) => s.nodes.find((n) => n.id === props.nodeId)?.data.layerComposition,
  )
  return doc ? <LayerEditor {...props} /> : <ImageOperationWorkspace {...props} kind="layers" />
}
