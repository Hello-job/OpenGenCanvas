import type { XYPosition } from '@xyflow/react'

import type { CanvasEdge, CanvasNode } from '@/pages/canvas/editor/document'

const DIRECTOR_SHOT_HORIZONTAL_GAP = 200
const DIRECTOR_SHOT_VERTICAL_GAP = 96
const DEFAULT_DIRECTOR_NODE_WIDTH = 420
const DEFAULT_IMAGE_NODE_HEIGHT = 640
const DEFAULT_VIDEO_NODE_HEIGHT = 420

export function getDirectorCameraShotNodePosition(
  directorNode: CanvasNode,
  nodes: CanvasNode[],
  edges: CanvasEdge[],
): XYPosition {
  const connectedTargetIds = new Set(
    edges.filter((edge) => edge.source === directorNode.id).map((edge) => edge.target),
  )
  let nextY = directorNode.position.y

  for (const node of nodes) {
    if (!connectedTargetIds.has(node.id) || (node.type !== 'image' && node.type !== 'video')) {
      continue
    }
    const nodeHeight =
      node.size?.height ??
      (node.type === 'video' ? DEFAULT_VIDEO_NODE_HEIGHT : DEFAULT_IMAGE_NODE_HEIGHT)
    nextY = Math.max(nextY, node.position.y + nodeHeight + DIRECTOR_SHOT_VERTICAL_GAP)
  }

  return {
    x:
      directorNode.position.x +
      (directorNode.size?.width ?? DEFAULT_DIRECTOR_NODE_WIDTH) +
      DIRECTOR_SHOT_HORIZONTAL_GAP,
    y: nextY,
  }
}
