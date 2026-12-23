import type { CanvasDocument, CanvasNode } from './document'
import type { ModelTemplate } from '@openmera/client/lib/models/parameters'
import { nodePolicies } from './nodes/builtins'

export function parseClipboardNode(text: string, catalog: ModelTemplate[] = []): CanvasNode | null {
  if (text.length > 200_000) return null
  try {
    const value = JSON.parse(text)
    const n = value?.format === 'openmera-node-v1' ? value.node : null
    if (!n || typeof n.type !== 'string' || !nodePolicies.has(n.type) || typeof n.name !== 'string')
      return null
    const data = nodePolicies.get(n.type).clipboard(n.data, catalog)
    if (!data) return null
    return {
      id: '',
      schemaVersion: 1,
      type: n.type,
      name: n.name.slice(0, 200),
      position: { x: 0, y: 0 },
      data,
    }
  } catch {
    return null
  }
}

// Clipboard is untrusted. Reuse each registered node's sanitizer, never import task state or URLs.
export function parseClipboardGraph(
  text: string,
  catalog: ModelTemplate[] = [],
): CanvasDocument | null {
  const legacy = parseClipboardNode(text, catalog)
  if (legacy) return { nodes: [{ ...legacy, id: 'legacy' }], edges: [] }
  if (text.length > 2_000_000) return null
  try {
    const value = JSON.parse(text)
    if (
      value?.format !== 'openmera-graph-v1' ||
      !Array.isArray(value.nodes) ||
      !Array.isArray(value.edges) ||
      !value.nodes.length ||
      value.nodes.length > 1000 ||
      value.edges.length > 4000
    )
      return null
    const nodes: CanvasNode[] = []
    const ids = new Set<string>()
    for (const raw of value.nodes) {
      const node = parseClipboardNode(
        JSON.stringify({ format: 'openmera-node-v1', node: raw }),
        catalog,
      )
      if (
        !node ||
        typeof raw.id !== 'string' ||
        ids.has(raw.id) ||
        !Number.isFinite(raw.position?.x) ||
        !Number.isFinite(raw.position?.y) ||
        Math.abs(raw.position.x) > 1_000_000 ||
        Math.abs(raw.position.y) > 1_000_000
      )
        return null
      ids.add(raw.id)
      nodes.push({
        ...node,
        id: raw.id,
        position: { x: raw.position.x, y: raw.position.y },
        ...(Number.isFinite(raw.size?.width) &&
        raw.size.width >= 1 &&
        raw.size.width <= (raw.type === 'group' ? 32768 : 4096) &&
        Number.isFinite(raw.size?.height) &&
        raw.size.height >= 1 &&
        raw.size.height <= (raw.type === 'group' ? 32768 : 4096)
          ? { size: { width: raw.size.width, height: raw.size.height } }
          : {}),
      })
    }
    const edges = value.edges
      .filter(
        (edge: { source?: string; target?: string; order?: number } | null) =>
          edge &&
          typeof edge.source === 'string' &&
          ids.has(edge.source) &&
          typeof edge.target === 'string' &&
          ids.has(edge.target) &&
          Number.isInteger(edge.order) &&
          edge.order! >= 0,
      )
      .map(
        (
          edge: { source: string; target: string; order: number; derived?: boolean },
          index: number,
        ) => ({
          id: `clipboard-${index}`,
          ...(edge.derived === true ? { derived: true } : {}),
          source: edge.source,
          target: edge.target,
          order: edge.order,
        }),
      )
    return { nodes, edges }
  } catch {
    return null
  }
}
