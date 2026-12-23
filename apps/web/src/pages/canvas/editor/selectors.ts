import type { CanvasDocument, CanvasNode } from './document'

const indexes = new WeakMap<CanvasDocument['nodes'], Map<string, CanvasNode>>()
export function findNode(document: CanvasDocument, id: string) {
  let index = indexes.get(document.nodes)
  if (!index) {
    index = new Map(document.nodes.map((node) => [node.id, node]))
    indexes.set(document.nodes, index)
  }
  return index.get(id)
}
