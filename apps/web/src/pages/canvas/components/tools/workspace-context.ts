import type { CanvasEditor } from '../../editor/editor'
import type { ImageRecipeId } from '@/pages/canvas/editor/image/recipes/catalog'
import { createContext, useContext, type ComponentType } from 'react'
export type ToolWorkspaceOptions = {
  confirmCutout?: boolean
  preset?: ImageRecipeId
  grid?: { rows: number; columns: number }
  frame?: 'first' | 'current' | 'last'
}
export type ToolWorkspaceProps = {
  nodeId: string
  onClose: () => void
  onBusyChange?: (busy: boolean) => void
  options?: ToolWorkspaceOptions
}
export type ToolWorkspaceDefinition = {
  id: string
  resolveTarget?: (editor: CanvasEditor, nodeId: string) => string
  Trigger?: ComponentType<{ nodeId: string }>
  readOnly?: boolean
  Icon?: ComponentType<{ className?: string }>
  label?: string
  Component: ComponentType<ToolWorkspaceProps>
}
export const ToolWorkspaceContext = createContext<
  (id: string, nodeId: string, options?: ToolWorkspaceOptions) => void
>(() => {
  throw new Error('工具宿主不可用')
})
export const useToolWorkspace = () => useContext(ToolWorkspaceContext)

export const ActiveToolWorkspaceContext = createContext<{
  id: string
  nodeId: string
  busy?: boolean
} | null>(null)
export function useInlineImageToolActive(nodeId: string) {
  const active = useContext(ActiveToolWorkspaceContext)
  return !!active && !active.id.endsWith('.preview') && active.nodeId === nodeId
}

export function useImageToolHidesToolbar(nodeId: string) {
  const active = useContext(ActiveToolWorkspaceContext)
  return (
    !!active &&
    active.nodeId === nodeId &&
    !['image.preview', 'image.lighting', 'image.multi-angle', 'image.enhance'].includes(active.id)
  )
}
