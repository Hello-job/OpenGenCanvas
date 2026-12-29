import type { CanvasNode } from '../document'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { nodePolicies } from '../nodes/builtins'
import { isContainer, memberIds, replaceGroupMembers } from './membership'

// Resolve membership once on drop, using canvas coordinates rather than viewport pixels.
// Moving a container carries its members without claiming nodes it passes over.
export function resolveGroupDrop(
  nodes: CanvasNode[],
  moved: Set<string>,
  catalog: ModelTemplate[],
  measurements: Record<string, { width: number; height: number }> = {},
) {
  const protectedIds = new Set(
    nodes.filter((node) => node.type === 'storyboard' || moved.has(node.id)).flatMap(memberIds),
  )
  const groups = nodes.filter((node) => node.type === 'group' && !moved.has(node.id))
  const targets = new Map<string, string | undefined>()
  for (const node of nodes) {
    if (!moved.has(node.id) || isContainer(node) || protectedIds.has(node.id)) continue
    const size = measurements[node.id] ?? nodePolicies.get(node.type).size(node, catalog)
    const x = node.position.x + size.width / 2
    const y = node.position.y + size.height / 2
    // Overlapping groups: prefer the smallest enclosing group; later groups win ties.
    let target: CanvasNode | undefined
    let area = Infinity
    for (const group of groups) {
      const bounds = nodePolicies.get('group').size(group, catalog)
      const nextArea = bounds.width * bounds.height
      if (
        x >= group.position.x &&
        x <= group.position.x + bounds.width &&
        y >= group.position.y &&
        y <= group.position.y + bounds.height &&
        nextArea <= area
      ) {
        target = group
        area = nextArea
      }
    }
    targets.set(node.id, target?.id)
  }
  let changed = false
  const next = nodes.map((node) => {
    if (!node.data.group) return node
    const previous = node.data.group.members
    const members = previous.filter((id) => !targets.has(id) || targets.get(id) === node.id)
    for (const [id, target] of targets)
      if (target === node.id && !members.includes(id)) members.push(id)
    if (members.length === previous.length && members.every((id, i) => id === previous[i]))
      return node
    changed = true
    return { ...node, data: { ...node.data, group: replaceGroupMembers(node.data.group, members) } }
  })
  return changed ? next : nodes
}
