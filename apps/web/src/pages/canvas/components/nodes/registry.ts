import type { ToolWorkspaceDefinition } from '@/pages/canvas/components/tools/workspace-context'
import type { NodePolicy } from '@/pages/canvas/editor/nodes/policy'
import type { ToolDefinition } from '@/pages/canvas/editor/tool-registry'
import type { NodeProps } from '@xyflow/react'
import type { FlowNode } from '@/pages/canvas/editor/flow-projection'
import type { ComponentType } from 'react'
import type { LucideIcon } from 'lucide-react'
import type { CanvasNode, NodeKind } from '@/pages/canvas/editor/document'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'

export type NodeViewProps = NodeProps<FlowNode> & {
  node: CanvasNode
  definition: NodeDefinition
}
export type NodeDefinition = {
  type: NodeKind
  label: string
  Icon: LucideIcon
  Component: ComponentType<NodeViewProps>
  Editor?: ComponentType<{ node: CanvasNode }>
  tools?: readonly ToolDefinition[]
  workspaces?: readonly ToolWorkspaceDefinition[]
  acceptsInput: boolean
  size: (node: CanvasNode, catalog: ModelTemplate[]) => { width: number; height: number }
}

export function defineNodeView(
  policy: NodePolicy,
  view: Omit<NodeDefinition, 'type' | 'acceptsInput' | 'size'>,
): NodeDefinition {
  return { ...view, type: policy.type, acceptsInput: policy.acceptsInput, size: policy.size }
}

// Registration happens once at editor composition, never during a React render.
export function createNodeRegistry(definitions: readonly NodeDefinition[]) {
  const entries = new Map<NodeKind, NodeDefinition>()
  for (const definition of definitions) {
    if (entries.has(definition.type)) throw new Error(`Duplicate node type: ${definition.type}`)
    entries.set(definition.type, Object.freeze({ ...definition }))
  }
  return {
    list: Object.freeze([...entries.values()]),
    get(type: NodeKind) {
      const definition = entries.get(type)
      if (!definition) throw new Error(`Unregistered node type: ${type}`)
      return definition
    },
  }
}
