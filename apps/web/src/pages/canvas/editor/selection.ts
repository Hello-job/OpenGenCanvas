import { expandSelection, remapMembers } from './groups/membership'
import { canConnect, type CanvasDocument, type CanvasNode } from './document'
import { nodePolicies } from './nodes/builtins'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { reconcilePrompts, remapPromptParts } from './prompt'
import { remapScript } from './script/document'

export type SelectionLayout = 'grid' | 'horizontal' | 'vertical'

export function selectedGraph(document: CanvasDocument, ids: string[]): CanvasDocument {
  const selected = expandSelection(document.nodes, ids)
  return {
    nodes: document.nodes.filter((node) => selected.has(node.id)),
    edges: document.edges.filter((edge) => selected.has(edge.source) && selected.has(edge.target)),
  }
}

// tamen-web selection layout: geometric ordering, variable cell sizes, 48px spacing.
export function arrangeSelection(
  nodes: CanvasNode[],
  layout: SelectionLayout,
  catalog: ModelTemplate[],
) {
  if (nodes.length < 2) return {}
  const ordered = [...nodes].sort(
    (a, b) => a.position.y - b.position.y || a.position.x - b.position.x,
  )
  const x = Math.min(...nodes.map((node) => node.position.x))
  const y = Math.min(...nodes.map((node) => node.position.y))
  const columns =
    layout === 'horizontal'
      ? nodes.length
      : layout === 'vertical'
        ? 1
        : Math.ceil(Math.sqrt(nodes.length))
  const widths = Array<number>(columns).fill(0)
  const heights = Array<number>(Math.ceil(nodes.length / columns)).fill(0)
  ordered.forEach((node, index) => {
    const size = nodePolicies.get(node.type).size(node, catalog)
    widths[index % columns] = Math.max(widths[index % columns], size.width)
    heights[Math.floor(index / columns)] = Math.max(
      heights[Math.floor(index / columns)],
      size.height,
    )
  })
  const offsets = (sizes: number[]) => {
    let offset = 0
    return sizes.map((size) => {
      const current = offset
      offset += size + 48
      return current
    })
  }
  const xs = offsets(widths),
    ys = offsets(heights)
  return Object.fromEntries(
    ordered.map((node, index) => [
      node.id,
      {
        x: x + xs[index % columns],
        y: y + ys[Math.floor(index / columns)],
      },
    ]),
  )
}

export function cloneGraph(
  graph: CanvasDocument,
  position: CanvasNode['position'],
): CanvasDocument {
  if (!graph.nodes.length) return { nodes: [], edges: [] }
  const x = Math.min(...graph.nodes.map((node) => node.position.x))
  const y = Math.min(...graph.nodes.map((node) => node.position.y))
  const ids = new Map(graph.nodes.map((node) => [node.id, crypto.randomUUID()]))
  const nodes = graph.nodes.map((node) => ({
    ...structuredClone(node),
    id: ids.get(node.id)!,
    data: remapScript(
      remapPromptParts(
        remapMembers(
          {
            ...structuredClone(node.data),
            ...(node.data.outputSelection?.baseTaskId ? { outputSelection: undefined } : {}),
          },
          ids,
        ),
        ids,
      ),
      ids,
    ),
    position: { x: node.position.x - x + position.x, y: node.position.y - y + position.y },
  }))
  const result: CanvasDocument = { nodes, edges: [] }
  for (const edge of [...graph.edges].sort((a, b) => a.order - b.order)) {
    const source = ids.get(edge.source),
      target = ids.get(edge.target)
    if (!source || !target || !canConnect(result, source, target)) continue
    result.edges.push({
      id: crypto.randomUUID(),
      source,
      target,
      order: result.edges.filter((item) => item.target === target).length,
    })
  }
  return reconcilePrompts(result)
}
