import type { CanvasNode, NodeKind } from '../document'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import type { SavedNode, SavedEdge } from '@/types/canvas'

// Pure per-type rules. No React, task store, HTTP or save scheduler in this interface.
export type NodePolicy = {
  type: NodeKind
  defaultName: string
  createData: () => CanvasNode['data']
  outputPort: SavedEdge['sourcePort']
  referencePort: SavedEdge['targetPort']
  inputField: 'text' | 'prompt'
  modelKind?: ModelTemplate['kind']
  acceptsInput: boolean
  size: (node: CanvasNode, catalog: ModelTemplate[]) => { width: number; height: number }
  serialize: (node: CanvasNode, taskId?: string) => Pick<SavedNode, 'data' | 'result' | 'taskId'>
  restore: (node: SavedNode) => CanvasNode['data']
  clipboard: (data: unknown, catalog: ModelTemplate[]) => CanvasNode['data'] | null
}

export function createNodePolicyRegistry(policies: readonly NodePolicy[]) {
  const entries = new Map<NodeKind, NodePolicy>()
  for (const policy of policies) {
    if (entries.has(policy.type)) throw new Error(`Duplicate node policy: ${policy.type}`)
    entries.set(policy.type, Object.freeze({ ...policy }))
  }
  return {
    has(type: string): type is NodeKind {
      return entries.has(type as NodeKind)
    },
    get(type: NodeKind) {
      const policy = entries.get(type)
      if (!policy) throw new Error(`Unregistered node policy: ${type}`)
      return policy
    },
  }
}
