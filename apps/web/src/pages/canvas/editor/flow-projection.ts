import { expandGroupPositions, isContainer } from './groups/membership'
import { storyboardSize } from './storyboard/layout'
import type { Edge, Node } from '@xyflow/react'
import type { CanvasDocument, CanvasNode, NodeKind } from './document'

export type FlowNode = Node<{ nodeId: string; groupId?: string; slot?: number }, NodeKind>
type Size = { width: number; height: number }
export type FlowPresentation = {
  selectedId: string | null
  selectedIds?: string[]
  measurements: Record<string, Size>
  positions: Record<string, CanvasNode['position']>
  resizes?: Record<string, { position: CanvasNode['position']; size: Size }>
}

// Content is read by each node. Only geometry/selection/identity belong to the Flow projection.
export function createNodeProjection() {
  let previous: FlowNode[] = []
  let index = new Map<string, FlowNode>()
  return (nodes: CanvasDocument['nodes'], presentation: FlowPresentation): FlowNode[] => {
    const selectedIds = new Set(
      presentation.selectedIds ?? (presentation.selectedId ? [presentation.selectedId] : []),
    )
    const positions = expandGroupPositions(nodes, presentation.positions)
    const cells = new Map<
      string,
      { groupId: string; slot: number; width: number; height: number }
    >()
    for (const group of nodes)
      if (group.data.storyboard) {
        const grid = group.data.storyboard,
          size = storyboardSize(grid)
        grid.slots.forEach((id, slot) => {
          if (id)
            cells.set(id, {
              groupId: group.id,
              slot,
              width: size.cellWidth,
              height: size.cellHeight,
            })
        })
      }
    const next = nodes.map((node) => {
      const old = index.get(node.id)
      const resize = node.type === 'group' ? presentation.resizes?.[node.id] : undefined
      let position = resize?.position ?? positions[node.id] ?? node.position
      if (old && old.position.x === position.x && old.position.y === position.y)
        position = old.position
      const cell = cells.get(node.id)
      const frame =
        cell ??
        (node.data.storyboard
          ? storyboardSize(node.data.storyboard)
          : node.type === 'group'
            ? (resize?.size ?? node.size ?? { width: 600, height: 400 })
            : undefined)
      const zIndex = isContainer(node) ? -1 : cell ? 1 : (node.zIndex ?? 0)
      const measured = presentation.measurements[node.id]
      const selected = selectedIds.has(node.id)
      if (
        old &&
        old.type === node.type &&
        old.position === position &&
        old.measured === measured &&
        old.selected === selected &&
        old.zIndex === zIndex &&
        old.data.groupId === cell?.groupId &&
        old.data.slot === cell?.slot &&
        old.width === frame?.width &&
        old.height === frame?.height
      )
        return old
      return {
        id: node.id,
        type: node.type,
        className: 'group/flow-node',
        position,
        measured,
        data:
          old && old.data.groupId === cell?.groupId && old.data.slot === cell?.slot
            ? old.data
            : { nodeId: node.id, groupId: cell?.groupId, slot: cell?.slot },
        width: frame?.width,
        height: frame?.height,
        style: frame ? { width: frame.width, height: frame.height } : undefined,
        draggable: cell ? false : undefined,
        selectable: cell ? false : undefined,
        connectable: cell ? false : undefined,
        selected,
        zIndex,
      }
    })
    if (next.length === previous.length && next.every((node, i) => node === previous[i]))
      return previous
    previous = next
    index = new Map(next.map((node) => [node.id, node]))
    return next
  }
}

export function createEdgeProjection() {
  let previous: Edge[] = []
  let index = new Map<string, { document: CanvasDocument['edges'][number]; view: Edge }>()
  return (
    edges: CanvasDocument['edges'],
    selected: string[],
    activeNodes: (string | null)[],
    activeEdges: (string | null)[],
  ) => {
    const next = edges.map((edge) => {
      const old = index.get(edge.id)
      const isSelected = selected.includes(edge.id)
      const flowing =
        activeNodes.includes(edge.source) ||
        activeNodes.includes(edge.target) ||
        activeEdges.includes(edge.id)
      if (
        old?.document === edge &&
        old.view.selected === isSelected &&
        old.view.data?.flowing === flowing
      )
        return old.view
      return { ...edge, type: 'flowing', selected: isSelected, data: { flowing } }
    })
    if (next.length === previous.length && next.every((edge, i) => edge === previous[i]))
      return previous
    previous = next
    index = new Map(edges.map((edge, i) => [edge.id, { document: edge, view: next[i] }]))
    return next
  }
}
