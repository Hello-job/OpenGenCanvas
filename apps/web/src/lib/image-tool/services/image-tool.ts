import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import type { components } from '@opengencanvas/contracts'
import { accountRequest, APIError } from '@opengencanvas/client/services/api/auth'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type {
  ImageToolBatch,
  ImageToolInput,
  ImageToolPage,
  ImageToolReferenceInput,
  ImageToolTask,
  ImageToolReuse,
  ProductHistoryBatch,
  ProductHistoryPage,
} from '@opengencanvas/client/types/image-tool'

const base = 'tools/image-generator'

export function listProductHistory(
  scopeId: string,
  productTool: string,
  cursor: string | null,
  status: string,
  search: string,
  signal?: AbortSignal,
  legacyOnly = false,
) {
  const query = new URLSearchParams({ scopeId, productTool })
  if (legacyOnly) query.set('legacy', 'true')
  if (cursor) query.set('cursor', cursor)
  if (status) query.set('status', status)
  if (search) query.set('search', search)
  return accountRequest<ProductHistoryPage>(
    `tools/product-set/history?${query}`,
    undefined,
    'GET',
    { signal },
  )
}

export const getProductHistoryItem = (scopeId: string, id: string, signal?: AbortSignal) =>
  accountRequest<ProductHistoryBatch>(
    `tools/product-set/history/${encodeURIComponent(id)}?${new URLSearchParams({ scopeId })}`,
    undefined,
    'GET',
    { signal },
  )

export async function readImageToolAsset(url: string) {
  const response = await sessionFetch(url, { credentials: 'same-origin', cache: 'no-store' })
  if (!response.ok) throw new Error('下载失败，请重新读取作品后重试')
  return response.blob()
}

export const getImageToolModels = (signal?: AbortSignal) =>
  accountRequest<components['schemas']['ModelList']>('models', undefined, 'GET', { signal })

export const createImageToolTasks = (input: ImageToolInput) =>
  accountRequest<ImageToolBatch>(`${base}/tasks`, input, 'POST', { submitCreation: true })

export function listImageToolTasks(
  scopeId: string,
  cursor: string | null = null,
  status = '',
  search = '',
  signal?: AbortSignal,
  productSet = false,
  productTool?: string,
  legacyOnly = false,
) {
  const query = new URLSearchParams({ scopeId })
  if (legacyOnly) query.set('legacy', 'true')
  if (productSet) query.set('productSet', 'true')
  if (productTool) query.set('productTool', productTool)
  if (cursor) query.set('cursor', cursor)
  if (status) query.set('status', status)
  if (search) query.set('search', search)
  return accountRequest<ImageToolPage>(`${base}/tasks?${query}`, undefined, 'GET', { signal })
}

export const getImageToolRequest = (scopeId: string, requestId: string) =>
  accountRequest<ImageToolBatch>(
    `${base}/requests/${encodeURIComponent(requestId)}?${new URLSearchParams({ scopeId })}`,
  )

export const getImageToolTask = (scopeId: string, id: string, signal?: AbortSignal) =>
  accountRequest<ImageToolTask>(
    `${base}/tasks/${encodeURIComponent(id)}?${new URLSearchParams({ scopeId })}`,
    undefined,
    'GET',
    { signal },
  )

export const getImageToolInput = (scopeId: string, id: string, signal?: AbortSignal) =>
  accountRequest<ImageToolReuse>(
    `${base}/tasks/${encodeURIComponent(id)}/input?${new URLSearchParams({ scopeId })}`,
    undefined,
    'GET',
    { signal },
  )

export const reconcileImageToolTask = (scopeId: string, id: string, signal?: AbortSignal) =>
  accountRequest<ImageToolTask>(
    `${base}/tasks/${encodeURIComponent(id)}/reconcile`,
    { scopeId },
    'POST',
    { signal },
  )

export async function uploadImageToolReference(input: ImageToolReferenceInput, file: File) {
  const form = new FormData()
  form.set('input', JSON.stringify(input))
  form.set('file', file)
  const response = await sessionFetch(`/api/v1/${base}/references`, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'X-OpenGenCanvas-Request': '1' },
    body: form,
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => ({ error: 'internal_error' }))) as {
      error: string
    }
    throw new APIError(response.status, body.error)
  }
  return response.json() as Promise<ImageAsset>
}

export const getImageStyles = (signal?: AbortSignal) =>
  accountRequest<{ styles: components['schemas']['ImageStyle'][] }>(
    `${base}/styles`,
    undefined,
    'GET',
    { signal },
  )

export const getStyleLibrary = (signal?: AbortSignal) =>
  accountRequest<{ entries: components['schemas']['ImageStyleLibraryEntry'][] }>(
    `${base}/style-library`,
    undefined,
    'GET',
    { signal },
  )
export const updateStyleLibrary = (
  id: string,
  action: components['schemas']['ImageStyleLibraryUpdate']['action'],
) => accountRequest<void>(`${base}/style-library/${encodeURIComponent(id)}`, { action }, 'PUT')
