import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import { accountRequest, APIError } from '@opengencanvas/client/services/api/auth'
import type {
  StudioSceneResponse,
  StudioAsset,
  StudioBuildResult,
  StudioConversation,
  StudioDetail,
  StudioProject,
  StudioSaveInput,
  StudioSummary,
} from '@/types/studio'

export const listStudios = () => accountRequest<{ projects: StudioSummary[] }>('studios')
export const studioCapabilities = () =>
  accountRequest<{ canBuild: boolean; canGenerate: boolean }>('studios/capabilities')
export const createStudio = (id: string, name = '未命名 3D-BOX') =>
  accountRequest<StudioProject>(`studios/${id}`, { name }, 'PUT')
export const getStudio = (id: string, signal?: AbortSignal) =>
  accountRequest<StudioDetail>(`studios/${id}`, undefined, 'GET', { signal })
export const saveStudio = (id: string, input: StudioSaveInput) =>
  accountRequest<StudioProject>(`studios/${id}`, input, 'PATCH')
export const studioSaveReceipt = (id: string, request: string) =>
  accountRequest<StudioProject>(`studios/${id}/save-requests/${request}`)
export const deleteStudio = (id: string, revision: number) =>
  accountRequest(`studios/${id}`, { revision }, 'DELETE')
export const getStudioConversation = (id: string) =>
  accountRequest<StudioConversation>(`studios/${id}/conversation`)
export const buildStudioScene = (
  id: string,
  requestId: string,
  baseRevision: number,
  source: string,
) => accountRequest<StudioBuildResult>(`studios/${id}/build`, { requestId, baseRevision, source })
export async function uploadStudioAsset(
  id: string,
  file: File,
  requestId: string,
): Promise<StudioAsset> {
  const body = new FormData()
  body.set('requestId', requestId)
  body.set('file', file)
  const response = await sessionFetch(`/api/v1/studios/${id}/assets`, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'X-OpenGenCanvas-Request': '1' },
    body,
  })
  if (!response.ok) {
    const value = await response.json().catch(() => ({ error: 'internal_error' }))
    throw new APIError(response.status, value.error)
  }
  return response.json() as Promise<StudioAsset>
}

export const respondStudioScene = (id: string, run: string, input: StudioSceneResponse) =>
  accountRequest<void>(`studios/${id}/agent-runs/${run}/scene-read`, input)
