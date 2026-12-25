import { isContainer, expandSelection, pruneMembers } from './groups/membership'
import { canConnect, connectionSources, type CanvasDocument, type CanvasNode } from './document'

export function updateNode(
  document: CanvasDocument,
  id: string,
  update: (node: CanvasNode) => CanvasNode,
): CanvasDocument {
  const index = document.nodes.findIndex((node) => node.id === id)
  if (index < 0) return document
  const next = update(document.nodes[index])
  if (next === document.nodes[index]) return document
  const nodes = document.nodes.slice()
  nodes[index] = next
  return { nodes, edges: document.edges }
}

export function connectNodes(
  document: CanvasDocument,
  source: string,
  target: string,
): CanvasDocument {
  if (!canConnect(document, source, target)) return document
  if (document.nodes.some((node) => node.id === source && isContainer(node)))
    return connectionSources(document, source).reduce(
      (next, member) => connectNodes(next, member.id, target),
      document,
    )
  return {
    nodes: document.nodes,
    edges: [
      ...document.edges,
      {
        id: crypto.randomUUID(),
        source,
        target,
        ...(document.nodes.some((n) => n.id === source && n.type === 'director') && {
          derived: true,
        }),
        order:
          Math.max(
            -1,
            ...document.edges.filter((edge) => edge.target === target).map((edge) => edge.order),
          ) + 1,
      },
    ],
  }
}

export function removeNodes(document: CanvasDocument, ids: string[]): CanvasDocument {
  const removed = expandSelection(document.nodes, ids)
  if (!document.nodes.some((node) => removed.has(node.id))) return document
  return {
    nodes: document.nodes
      .filter((node) => !removed.has(node.id))
      .map((node) => pruneMembers(node, removed)),
    edges: document.edges.filter((edge) => !removed.has(edge.source) && !removed.has(edge.target)),
  }
}

export function removeEdges(document: CanvasDocument, ids: string[]): CanvasDocument {
  const removed = new Set(ids)
  if (!document.edges.some((edge) => removed.has(edge.id))) return document
  const remaining = document.edges.filter((edge) => !removed.has(edge.id))
  const order = new Map<string, number>()
  // Array insertion order can differ from the user's sorted resource order.
  const ranks = new Map(
    [...remaining]
      .sort((a, b) => a.order - b.order)
      .map((edge) => {
        const index = order.get(edge.target) ?? 0
        order.set(edge.target, index + 1)
        return [edge.id, index] as const
      }),
  )
  return {
    nodes: document.nodes,
    edges: remaining.map((edge) => {
      const index = ranks.get(edge.id)!
      return edge.order === index ? edge : { ...edge, order: index }
    }),
  }
}
