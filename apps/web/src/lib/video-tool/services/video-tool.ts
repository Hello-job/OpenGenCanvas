import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import type { components } from '@opengencanvas/contracts'
import { accountRequest, APIError } from '@opengencanvas/client/services/api/auth'
import type {
  VideoToolInput,
  VideoToolTask,
  VideoToolPage,
  VideoToolReuse,
} from '@/types/video-tool'

const base = 'tools/video-generator'
export const createVideoToolTask = (input: VideoToolInput) =>
  accountRequest<VideoToolTask>(`${base}/tasks`, input, 'POST', { submitCreation: true })

export function listVideoToolTasks(
  scopeId: string,
  cursor: string | null = null,
  status = '',
  search = '',
  signal?: AbortSignal,
) {
  const query = new URLSearchParams({ scopeId })
  if (cursor) query.set('cursor', cursor)
  if (status) query.set('status', status)
  if (search) query.set('search', search)
  return accountRequest<VideoToolPage>(`${base}/tasks?${query}`, undefined, 'GET', { signal })
}

export const getVideoToolRequest = (scopeId: string, requestId: string) =>
  accountRequest<VideoToolTask>(
    `${base}/requests/${encodeURIComponent(requestId)}?${new URLSearchParams({ scopeId })}`,
  )

export const getVideoToolTask = (scopeId: string, id: string, signal?: AbortSignal) =>
  accountRequest<VideoToolTask>(
    `${base}/tasks/${encodeURIComponent(id)}?${new URLSearchParams({ scopeId })}`,
    undefined,
    'GET',
    { signal },
  )

export const getVideoToolInput = (scopeId: string, id: string, signal?: AbortSignal) =>
  accountRequest<VideoToolReuse>(
    `${base}/tasks/${encodeURIComponent(id)}/input?${new URLSearchParams({ scopeId })}`,
    undefined,
    'GET',
    { signal },
  )

export async function uploadVideoReference(scopeId: string, requestId: string, file: Blob) {
  if (file.size > 64 * 1024 * 1024) throw new Error('文件超过素材库单次上传的 64 MB 限制')
  const form = new FormData()
  form.set('input', JSON.stringify({ scopeId, requestId }))
  form.set('file', file, 'reference.mp4')
  const response = await sessionFetch('/api/v1/tools/video-generator/references', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-OpenGenCanvas-Request': '1' },
    body: form,
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: 'internal_error' }))
    throw new APIError(response.status, body.error)
  }
  return response.json() as Promise<components['schemas']['VideoAsset']>
}
