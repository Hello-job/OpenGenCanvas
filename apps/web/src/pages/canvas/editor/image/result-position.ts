import type { CanvasEditor } from '../editor'
import { editorCardSize } from '../editor-card'
// Adapted from tamen-web image-node-placement.ts for OpenGenCanvas's top-left, flat nodes.
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { nodePolicies } from '@/pages/canvas/editor/nodes/builtins'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'

export function imageResultPosition(
  source: CanvasNode,
  result: CanvasNode,
  nodes: CanvasNode[],
  catalog: ModelTemplate[],
  side: 'left' | 'right' = 'right',
) {
  const size = nodePolicies.get(result.type).size(result, catalog)
  return adjacentPosition(source, size, nodes, catalog, side)
}

export function placeEditorCardByNode(
  editor: CanvasEditor,
  anchorId: string,
  side: 'left' | 'right',
) {
  const { nodes, catalog } = editor.read()
  const anchor = nodes.find((n) => n.id === anchorId)
  if (anchor) return adjacentPosition(anchor, editorCardSize, nodes, catalog, side)
}

function adjacentPosition(
  source: CanvasNode,
  size: { width: number; height: number },
  nodes: CanvasNode[],
  catalog: ModelTemplate[],
  side: 'left' | 'right',
) {
  const sourceSize = nodePolicies.get(source.type).size(source, catalog)
  const x =
    side === 'left'
      ? source.position.x - size.width - 128
      : source.position.x + sourceSize.width + 128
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
