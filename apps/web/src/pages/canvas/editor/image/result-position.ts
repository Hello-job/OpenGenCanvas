// Adapted from tamen-web image-node-placement.ts for OpenGenCanvas's top-left, flat nodes.
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { nodePolicies } from '@/pages/canvas/editor/nodes/builtins'
import type { ModelTemplate } from '@openmera/client/lib/models/parameters'

export function imageResultPosition(
  source: CanvasNode,
  result: CanvasNode,
  nodes: CanvasNode[],
  catalog: ModelTemplate[],
) {
  const sourceSize = nodePolicies.get(source.type).size(source, catalog)
  const size = nodePolicies.get(result.type).size(result, catalog)
  const x = source.position.x + sourceSize.width + 128
  const preferredY = source.position.y + (sourceSize.height - size.height) / 2
  const occupied = nodes
    .filter((node) => node.id !== source.id)
    .map((node) => ({ ...node.position, ...nodePolicies.get(node.type).size(node, catalog) }))
    .filter((rect) => x + size.width + 128 > rect.x && rect.x + rect.width + 128 > x)
  const candidates = [
    ...new Set([
      preferredY,
      ...occupied.flatMap((rect) => [rect.y + rect.height + 96, rect.y - size.height - 96]),
    ]),
  ].sort((a, b) => Math.abs(a - preferredY) - Math.abs(b - preferredY) || b - a)
  const y =
    candidates.find((top) =>
      occupied.every(
        (rect) => top + size.height + 96 <= rect.y || rect.y + rect.height + 96 <= top,
      ),
    ) ?? preferredY
  return { x, y }
}
