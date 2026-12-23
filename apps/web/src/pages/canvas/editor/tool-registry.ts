import type { CanvasEditor } from './editor'
import type { NodeKind } from './document'

export type ToolContext = {
  editor: Pick<CanvasEditor, 'read'> & {
    commands: Pick<
      CanvasEditor['commands'],
      | 'group'
      | 'ungroup'
      | 'convertGroup'
      | 'clearStorySlots'
      | 'addImageEditor'
      | 'add'
      | 'edit'
      | 'setModel'
      | 'setParameter'
      | 'paste'
      | 'duplicateMany'
      | 'duplicate'
      | 'removeNodes'
      | 'removeEdges'
      | 'connect'
      | 'undo'
      | 'redo'
    >
  }
  openWorkspace?: (id: string, nodeId: string) => void
  nodeId?: string
  edgeId?: string
  point: { x: number; y: number }
  copy: (id: string) => Promise<void>
  paste: (point: { x: number; y: number }) => Promise<void>
  download: (url: string) => void
}
export type ToolDefinition = {
  id: string
  label: string
  placements: readonly ('canvas' | 'node' | 'edge' | 'toolbar' | 'selection')[]
  nodeTypes?: readonly NodeKind[]
  mutates: boolean
  shortcut?: 'copy' | 'paste' | 'duplicate' | 'delete' | 'undo' | 'redo'
  disabled?: (context: ToolContext) => boolean
  run: (context: ToolContext) => void | Promise<void>
}

export function createToolRegistry(definitions: readonly ToolDefinition[]) {
  const entries = new Map<string, ToolDefinition>()
  for (const definition of definitions) {
    if (entries.has(definition.id)) throw new Error(`Duplicate tool: ${definition.id}`)
    entries.set(definition.id, Object.freeze({ ...definition }))
  }
  const matches = (tool: ToolDefinition, context: ToolContext) => {
    if (!tool.nodeTypes) return true
    const node = context.editor.read().nodes.find((n) => n.id === context.nodeId)
    return !!node && tool.nodeTypes.includes(node.type)
  }
  const available = (tool: ToolDefinition, context: ToolContext) => {
    const state = context.editor.read()
    if (tool.mutates && !state.writable) return false
    const node = state.nodes.find((n) => n.id === context.nodeId)
    if (context.nodeId && !node) return false
    if (context.edgeId && !state.edges.some((edge) => edge.id === context.edgeId)) return false
    if (!matches(tool, context)) return false
    return !tool.disabled?.(context)
  }
  return {
    list: Object.freeze([...entries.values()]),
    available,
    forPlacement(placement: ToolDefinition['placements'][number], context: ToolContext) {
      return [...entries.values()].filter(
        (tool) => tool.placements.includes(placement) && matches(tool, context),
      )
    },
    async execute(id: string, context: ToolContext) {
      const tool = entries.get(id)
      if (!tool) throw new Error(`Unregistered tool: ${id}`)
      // UI disabled states are hints; stale menus/keyboard actions are checked again here.
      if (!available(tool, context)) return
      await tool.run(context)
    },
  }
}
