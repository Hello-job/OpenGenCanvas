import type { CanvasDocument, CanvasNode } from '@/pages/canvas/editor/document'
import { imageResultPosition } from '../result-position'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
export function prepareBatch(
  document: CanvasDocument,
  root: CanvasNode,
  count: number,
  catalog: ModelTemplate[],
  requestId: string = crypto.randomUUID(),
) {
  if (
    count < 2 ||
    count >
      (catalog.find((model) => model.id === root.data.generation?.modelId)?.maxCanvasOutputs ??
        1) ||
    !Number.isInteger(count) ||
    root.type !== 'image' ||
    root.data.imageRecipe?.output?.format === 'svg' ||
    (root.data.imageOperation && root.data.imageOperation.kind !== 'expand') ||
    root.data.repaint ||
    root.data.imageEditor
  )
    throw new Error('不支持该批量输出设置')
  const refs = document.edges.filter((e) => e.target === root.id)
  if (
    document.nodes.length + count - 1 > 1000 ||
    document.edges.length + (count - 1) * refs.length > 4000
  )
    throw new Error('画布节点或连线数量已达上限')
  const graph: CanvasDocument = { nodes: [], edges: [] }
  for (let i = 1; i < count; i++) {
    const { data } = structuredClone(root)
    delete data.result
    delete data.outputSelection
    delete data.imageBatch
    const n = {
      ...root,
      id: crypto.randomUUID(),
      name: (root.name + ' ' + (i + 1)).slice(0, 200),
      data,
    }
    n.position = imageResultPosition(root, n, [...document.nodes, ...graph.nodes], catalog)
    graph.nodes.push(n)
    graph.edges.push(...refs.map((e) => ({ ...e, id: crypto.randomUUID(), target: n.id })))
  }
  const batch = {
    requestId,
    count,
    nodeIds: [root.id, ...graph.nodes.map((n) => n.id)],
  }
  return { graph, batch }
}
