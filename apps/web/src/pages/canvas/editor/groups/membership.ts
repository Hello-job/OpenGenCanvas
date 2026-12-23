import type { CanvasNode } from '../document'

export const isContainer = (node: Pick<CanvasNode, 'type'>) =>
  node.type === 'group' || node.type === 'storyboard'
export const memberIds = (node: CanvasNode): string[] =>
  node.data.group?.members ?? node.data.storyboard?.slots.filter((id): id is string => !!id) ?? []
export function expandSelection(nodes: CanvasNode[], ids: string[]) {
  const selected = new Set(ids)
  for (const node of nodes)
    if (selected.has(node.id)) for (const id of memberIds(node)) selected.add(id)
  return selected
}
export function remapMembers<
  T extends { group?: CanvasNode['data']['group']; storyboard?: CanvasNode['data']['storyboard'] },
>(data: T, ids: Map<string, string>, preserveSource = false): T {
  return {
    ...data,
    ...(data.group
      ? {
          group: {
            ...data.group,
            members: data.group.members.flatMap((id) => (ids.has(id) ? [ids.get(id)!] : [])),
            scriptSource:
              data.group.scriptSource && (preserveSource || ids.has(data.group.scriptSource.nodeId))
                ? {
                    ...data.group.scriptSource,
                    nodeId:
                      ids.get(data.group.scriptSource.nodeId) ?? data.group.scriptSource.nodeId,
                    itemIds: data.group.scriptSource.itemIds.filter((_, index) =>
                      ids.has(data.group!.members[index]),
                    ),
                    ...(data.group.scriptSource.sourceImageVersionIds
                      ? {
                          sourceImageVersionIds:
                            data.group.scriptSource.sourceImageVersionIds.filter((_, index) =>
                              ids.has(data.group!.members[index]),
                            ),
                        }
                      : {}),
                  }
                : undefined,
          },
        }
      : {}),
    ...(data.storyboard
      ? {
          storyboard: {
            ...data.storyboard,
            slots: data.storyboard.slots.map((id) => (id ? (ids.get(id) ?? null) : null)),
          },
        }
      : {}),
  }
}
// Removing/reordering outputs retains their item mapping. A manual addition has
// no script identity, so the edited container becomes an ordinary group.
export function replaceGroupMembers(
  group: NonNullable<CanvasNode['data']['group']>,
  members: string[],
) {
  const source = group.scriptSource
  return {
    ...group,
    members,
    scriptSource:
      source && members.every((id) => group.members.includes(id))
        ? {
            ...source,
            itemIds: members.map((id) => source.itemIds[group.members.indexOf(id)]),
            ...(source.sourceImageVersionIds
              ? {
                  sourceImageVersionIds: members.map(
                    (id) => source.sourceImageVersionIds![group.members.indexOf(id)],
                  ),
                }
              : {}),
          }
        : undefined,
  }
}

export function pruneMembers(node: CanvasNode, removed: Set<string>): CanvasNode {
  if (!memberIds(node).some((id) => removed.has(id))) return node
  const ids = new Map(
    memberIds(node)
      .filter((id) => !removed.has(id))
      .map((id) => [id, id]),
  )
  return { ...node, data: remapMembers(node.data, ids, true) }
}
export function expandGroupPositions(
  nodes: CanvasNode[],
  positions: Record<string, CanvasNode['position']>,
) {
  const cells = new Set(nodes.filter((n) => n.type === 'storyboard').flatMap(memberIds))
  // A storyboard slot owns its position; editing a child must not move it out of the grid.
  const result = Object.fromEntries(Object.entries(positions).filter(([id]) => !cells.has(id)))
  const byId = new Map(nodes.map((node) => [node.id, node]))
  for (const group of nodes) {
    const next = positions[group.id]
    if (
      !next ||
      !isContainer(group) ||
      (next.x === group.position.x && next.y === group.position.y)
    )
      continue
    for (const id of memberIds(group)) {
      const child = byId.get(id)
      if (child && (group.type === 'storyboard' || !positions[id]))
        result[id] = {
          x: child.position.x + next.x - group.position.x,
          y: child.position.y + next.y - group.position.y,
        }
    }
  }
  return result
}

export function canGroupSelection(nodes: CanvasNode[], ids: string[], grid = false) {
  const selected = new Set(ids)
  const members = nodes.filter((node) => selected.has(node.id))
  const claimed = new Set(nodes.flatMap(memberIds))
  return (
    members.length >= 2 &&
    !members.some((node) => isContainer(node) || claimed.has(node.id)) &&
    (!grid || (members.length <= 25 && members.every((node) => node.type === 'image')))
  )
}

export function canConvertToStoryboard(nodes: CanvasNode[], group: CanvasNode) {
  const ids = memberIds(group)
  if (group.type !== 'group' || !ids.length || ids.length > 25) return false
  const images = new Set(nodes.filter((node) => node.type === 'image').map((node) => node.id))
  return ids.every((id) => images.has(id))
}
