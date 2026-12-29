import { Graph, layout, type EdgeLabel, type GraphLabel, type NodeLabel } from '@dagrejs/dagre'
import type { CanvasDocument, CanvasNode } from './document'
import { isContainer, memberIds } from './groups/membership'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { nodePolicies } from './nodes/builtins'

const horizontalGap = 160
const verticalGap = 96
const branchGap = 192
const standaloneColumns = 5
// Avoid floating-point drift creating another save when arranging the same graph again.
const coordinate = (value: number) => Math.round(value * 100) / 100

type LayoutGraph = Graph<GraphLabel, NodeLabel, EdgeLabel>

function forwardLevels(graph: LayoutGraph) {
  const ids = graph.nodes().sort()
  const levels = new Map(ids.map((id) => [id, 0]))
  const incoming = new Map(ids.map((id) => [id, graph.inEdges(id)!.length]))
  const ready = ids.filter((id) => incoming.get(id) === 0)
  const visited = new Set<string>()
  while (visited.size < ids.length) {
    // Group projection can introduce a cycle. Cut its backward ordering edge only.
    if (!ready.length) ready.push(ids.find((id) => !visited.has(id))!)
    const id = ready.shift()!
    if (visited.has(id)) continue
    visited.add(id)
    for (const target of graph.successors(id)!) {
      if (visited.has(target)) continue
      levels.set(target, Math.max(levels.get(target)!, levels.get(id)! + 1))
      incoming.set(target, incoming.get(target)! - 1)
      if (incoming.get(target) === 0) ready.push(target)
    }
  }
  return levels
}

function centerBranches(graph: LayoutGraph, columns: string[][]) {
  for (const column of [...columns].reverse()) {
    // Nearest non-overlapping positions to each parent's preferred branch center.
    // Pool colliding neighbors together so a dense branch expands both ways.
    const offsets: number[] = []
    const blocks: { start: number; end: number; total: number; count: number }[] = []
    let offset = 0
    column.forEach((id, index) => {
      const node = graph.node(id)!
      if (index > 0)
        offset += (graph.node(column[index - 1])!.height + node.height) / 2 + verticalGap
      offsets.push(offset)
      const children = graph
        .successors(id)!
        .map((child) => graph.node(child)!)
        .filter((child) => child.rank! > node.rank!)
      const center = children.length
        ? (Math.min(...children.map((child) => child.y! - child.height / 2)) +
            Math.max(...children.map((child) => child.y! + child.height / 2))) /
          2
        : node.y!
      blocks.push({ start: index, end: index, total: center - offset, count: 1 })
      while (blocks.length > 1) {
        const right = blocks.at(-1)!
        const left = blocks.at(-2)!
        if (left.total / left.count <= right.total / right.count) break
        blocks.splice(-2, 2, {
          start: left.start,
          end: right.end,
          total: left.total + right.total,
          count: left.count + right.count,
        })
      }
    })
    for (const block of blocks)
      for (let index = block.start; index <= block.end; index++)
        graph.node(column[index])!.y = block.total / block.count + offsets[index]
  }
}

export function arrangeCanvas(document: CanvasDocument, catalog: ModelTemplate[]) {
  // Containers move with their contents; member edges participate through the container.
  const owners = new Map(
    document.nodes
      .filter(isContainer)
      .flatMap((node) => memberIds(node).map((id) => [id, node.id])),
  )
  const nodes = document.nodes
    .filter((node) => !owners.has(node.id))
    .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)
  const positions: Record<string, CanvasNode['position']> = {}
  if (nodes.length < 2) return positions

  const graph = new Graph<GraphLabel, NodeLabel, EdgeLabel>()
  const sizes = new Map(
    nodes.map((node) => [node.id, nodePolicies.get(node.type).size(node, catalog)]),
  )
  const existing = new Set(nodes.map((node) => node.id))
  const linked = new Set<string>()
  for (const edge of document.edges) {
    const source = owners.get(edge.source) ?? edge.source
    const target = owners.get(edge.target) ?? edge.target
    if (source === target || !existing.has(source) || !existing.has(target)) continue
    linked.add(source)
    linked.add(target)
  }
  for (const node of nodes)
    if (linked.has(node.id)) graph.setNode(node.id, { ...sizes.get(node.id)! })
  for (const edge of document.edges) {
    const source = owners.get(edge.source) ?? edge.source
    const target = owners.get(edge.target) ?? edge.target
    if (source !== target && graph.hasNode(source) && graph.hasNode(target))
      graph.setEdge(source, target, {})
  }
  const standalone = nodes.filter((node) => !linked.has(node.id))
  const origin = {
    x: Math.min(...nodes.map((node) => node.position.x)),
    y: Math.min(...nodes.map((node) => node.position.y)),
  }
  let bottom = origin.y
  if (linked.size) {
    const levels = forwardLevels(graph)
    const widths: number[] = []
    for (const id of linked) {
      const level = levels.get(id)!
      widths[level] = Math.max(widths[level] ?? 0, sizes.get(id)!.width)
    }
    let x = origin.x
    const xs = widths.map((width) => {
      const current = x
      x += width + horizontalGap
      return current
    })
    // Only the nearest preceding level owns a branch. Long reference/shortcut
    // edges remain in the document but cannot pull unrelated descendants together.
    const hierarchy = new Graph<GraphLabel, NodeLabel, EdgeLabel>()
    for (const id of [...linked].sort()) hierarchy.setNode(id, { ...sizes.get(id)! })
    for (const edge of graph.edges())
      if (levels.get(edge.v)! + 1 === levels.get(edge.w)) hierarchy.setEdge(edge.v, edge.w, {})

    const remaining = new Set(linked)
    let band = origin.y
    for (const node of nodes) {
      if (!remaining.has(node.id)) continue
      const component: string[] = []
      const pending = [node.id]
      while (pending.length) {
        const id = pending.pop()!
        if (!remaining.delete(id)) continue
        component.push(id)
        pending.push(...hierarchy.neighbors(id)!)
      }
      const local = new Graph<GraphLabel, NodeLabel, EdgeLabel>().setGraph({
        rankdir: 'LR',
        ranksep: horizontalGap,
        nodesep: verticalGap,
        edgesep: 32,
        ranker: 'longest-path',
      })
      const included = new Set(component)
      const families = new Map<string, string[]>()
      for (const member of nodes) {
        if (!included.has(member.id)) continue
        const parents = hierarchy.predecessors(member.id)!.sort()
        const key = JSON.stringify([levels.get(member.id), parents])
        if (!families.has(key)) families.set(key, [])
        families.get(key)!.push(member.id)
      }
      for (const id of component.sort()) local.setNode(id, { ...sizes.get(id)! })
      for (const source of component)
        for (const target of hierarchy.successors(source)!.sort()) local.setEdge(source, target, {})
      layout(local, {
        constraints: [...families.values()].flatMap((ids) =>
          ids.slice(1).map((id, index) => ({ left: ids[index], right: id })),
        ),
      })
      const ranks = new Map<number, string[]>()
      for (const id of component) {
        const level = levels.get(id)!
        local.node(id)!.rank = level
        if (!ranks.has(level)) ranks.set(level, [])
        ranks.get(level)!.push(id)
      }
      const columns = [...ranks.entries()]
        .sort(([a], [b]) => a - b)
        .map(([, ids]) => ids.sort((a, b) => local.node(a)!.y! - local.node(b)!.y!))
      centerBranches(local, columns)
      const top = Math.min(...component.map((id) => local.node(id)!.y! - sizes.get(id)!.height / 2))
      for (const id of component) {
        const member = local.node(id)!
        positions[id] = {
          x: coordinate(xs[levels.get(id)!]),
          y: coordinate(band + member.y! - member.height / 2 - top),
        }
        bottom = Math.max(bottom, positions[id].y + member.height)
      }
      band = bottom + branchGap
    }
  }

  // Unconnected nodes occupy their own rows, separate from the relationship columns.
  let y = linked.size ? bottom + verticalGap : origin.y
  const widths = Array<number>(standaloneColumns).fill(0)
  standalone.forEach((node, index) => {
    const column = index % standaloneColumns
    widths[column] = Math.max(widths[column], sizes.get(node.id)!.width)
  })
  for (let start = 0; start < standalone.length; start += standaloneColumns) {
    let x = origin.x
    let height = 0
    standalone.slice(start, start + standaloneColumns).forEach((node, column) => {
      positions[node.id] = { x: coordinate(x), y: coordinate(y) }
      height = Math.max(height, sizes.get(node.id)!.height)
      x += widths[column] + horizontalGap
    })
    y += height + verticalGap
  }
  return positions
}
