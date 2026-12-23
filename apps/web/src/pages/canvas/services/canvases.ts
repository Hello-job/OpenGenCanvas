import { accountRequest } from '@openmera/client/services/api/auth'
import type {
  StudioProjectInput,
  CanvasAccess,
  CanvasBatch,
  CanvasBatchResult,
  CanvasLease,
  CanvasSummary,
  SavedCanvas,
  CanvasCollaborationSync,
  CanvasNodeGenerationHistory,
} from '@/types/canvas'

export const listCanvases = (scopeId?: string) =>
  accountRequest<{ canvases: CanvasSummary[] }>(
    scopeId ? `canvases?scopeId=${encodeURIComponent(scopeId)}` : 'canvases',
  )
export const createCanvas = (id = crypto.randomUUID(), name = '未命名画布', scopeId?: string) =>
  accountRequest<CanvasSummary>(`canvases/${id}`, { name, ...(scopeId ? { scopeId } : {}) }, 'PUT')
export const loadCanvas = (id: string, signal?: AbortSignal) =>
  accountRequest<SavedCanvas>(`canvases/${id}`, undefined, 'GET', { signal })
export function listNodeGenerationHistory(
  canvasId: string,
  nodeId: string,
  scopeId: string,
  cursor: string,
  signal: AbortSignal,
) {
  const search = new URLSearchParams({ scopeId })
  if (cursor) search.set('cursor', cursor)
  return accountRequest<CanvasNodeGenerationHistory>(
    `canvases/${canvasId}/nodes/${nodeId}/generation-history?${search}`,
    undefined,
    'GET',
    { signal },
  )
}
export const saveCanvas = (id: string, batch: CanvasBatch) =>
  accountRequest<CanvasBatchResult>(`canvases/${id}/batch`, batch, 'POST', {
    keepalive: new TextEncoder().encode(JSON.stringify(batch)).byteLength < 60000,
  })
export const savedBatch = (id: string, requestId: string) =>
  accountRequest<CanvasBatchResult>(`canvases/${id}/save-requests/${requestId}`)
export const claimCanvas = (id: string, sessionId: string, generation = 0, takeover = false) =>
  accountRequest<CanvasLease>(`canvases/${id}/lease`, { sessionId, generation, takeover })
export const releaseCanvas = (id: string, access: CanvasAccess) =>
  accountRequest(`canvases/${id}/lease/release`, access, 'POST', { keepalive: true })
export const syncCanvas = (id: string, access: CanvasAccess, after: number) =>
  accountRequest<CanvasCollaborationSync>(`canvases/${id}/collaboration/sync`, {
    sessionId: access.sessionId,
    generation: access.generation,
    after,
  })
export const lockCanvasNodes = (
  id: string,
  access: CanvasAccess,
  nodeIds: string[],
  release = false,
  restore = false,
) =>
  accountRequest(`canvases/${id}/collaboration/locks`, {
    sessionId: access.sessionId,
    generation: access.generation,
    collaboration: { protocol: 1, nodes: {}, edges: {}, locks: access.collaboration?.locks ?? {} },
    nodeIds,
    release,
    ...(restore ? { restore: true } : {}),
  })

export const listStudioProjects = (
  scopeId: string,
  studio: 'drama' | 'marketing',
  signal?: AbortSignal,
) =>
  accountRequest<{ canvases: CanvasSummary[] }>(
    `canvases?${new URLSearchParams({ scopeId, studio })}`,
    undefined,
    'GET',
    { signal },
  )
export const createStudioProject = (id: string, input: StudioProjectInput) =>
  accountRequest<CanvasSummary>(`canvases/${id}/studio-project`, input, 'PUT')
