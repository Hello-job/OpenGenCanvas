import { collaborationPalette } from '@/constants/collaboration'

type Members = readonly { userId: string }[]
const assignments = new WeakMap<Members, Map<string, number>>()

function preferredIndex(userId: string) {
  let hash = 2166136261
  for (const character of userId) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  return (hash >>> 0) % collaborationPalette.length
}

// Every client sees the same roster in a potentially different session order.
// Reserve distinct preferred colours first, then resolve only the collisions.
function assignColors(peers: Members) {
  const indices = new Map<string, number>()
  const used = new Set<number>()
  const collisions: string[] = []
  for (const id of [...new Set(peers.map((peer) => peer.userId))].sort()) {
    const index = preferredIndex(id)
    if (used.has(index)) collisions.push(id)
    else {
      used.add(index)
      indices.set(id, index)
    }
  }
  for (const id of collisions) {
    if (used.size === collaborationPalette.length) break
    let index = preferredIndex(id)
    while (used.has(index)) index = (index + 1) % collaborationPalette.length
    used.add(index)
    indices.set(id, index)
  }
  return indices
}

export function collaboratorColor(userId: string, peers: Members) {
  let indices = assignments.get(peers)
  if (!indices) {
    indices = assignColors(peers)
    assignments.set(peers, indices)
  }
  return collaborationPalette[indices.get(userId) ?? preferredIndex(userId)]
}
