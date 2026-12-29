import { APIError } from '@opengencanvas/client/services/api/auth'
import type { CanvasBatch, SavedNode } from '@/types/canvas'
import {
  claimCanvas,
  createCanvas,
  loadCanvas,
  releaseCanvas,
  saveCanvas,
} from '../../pages/canvas/services/canvases'

// Keep IDs and the exact batch across retries if a write response is lost.
export function prepareToolCanvas(
  scopeId: string,
  name: string,
  node: SavedNode,
  matches: (saved: SavedNode) => boolean,
) {
  const canvasId = crypto.randomUUID()
  const nodeId = node.id
  const sessionId = crypto.randomUUID()
  let pending: CanvasBatch | undefined
  async function open() {
    await createCanvas(canvasId, name, scopeId)
    const doc = await loadCanvas(canvasId)
    const source = doc.nodes.find((node) => node.id === nodeId)
    if (!source || !matches(source)) {
      if (doc.canvas.revision !== 0 || doc.nodes.length)
        throw new Error('此画布已更改，请从最近画布打开')
      if (!pending) {
        const lease = await claimCanvas(canvasId, sessionId)
        if (!lease.editable) throw new Error('画布正在另一页面编辑')
        pending = {
          sessionId,
          generation: lease.generation,
          requestId: crypto.randomUUID(),
          baseRevision: 0,
          ...(lease.collaboration
            ? { collaboration: { protocol: 1, nodes: {}, edges: {}, locks: {} } }
            : {}),
          nodes: {
            create: [node],
            update: [],
            delete: [],
          },
          edges: { create: [], update: [], delete: [] },
        }
      }
      try {
        await saveCanvas(canvasId, pending)
      } catch (cause) {
        if (cause instanceof APIError && (cause.status === 409 || cause.status === 423)) {
          const generation = pending.generation
          pending = undefined
          await releaseCanvas(canvasId, { sessionId, generation }).catch(() => undefined)
        }
        throw cause
      }
    }
    if (pending) await releaseCanvas(canvasId, { sessionId, generation: pending.generation })
    return { canvasId, nodeId }
  }
  return open
}
