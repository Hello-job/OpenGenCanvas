import type { DedicatedImageTool } from '@/lib/image-tool/dedicated-tools'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
import type { ImageToolInput } from '@opengencanvas/client/types/image-tool'
import type {
  ImageTemplate,
  ImageCreation,
  ImageCreationPage,
  ImageCreationUpdate,
  ImageCreationDraft,
} from '@opengencanvas/client/types/image-creations'

import type { ProductTool } from '@opengencanvas/client/lib/product-set/tools'

const base = 'tools/image-generator'
export const getImageTemplates = (signal?: AbortSignal) =>
  accountRequest<{ templates: ImageTemplate[] }>(`${base}/templates`, undefined, 'GET', { signal })
export function listImageCreations(
  scopeId: string,
  search: string,
  cursor: string | null,
  signal?: AbortSignal,
  productTool?: ProductTool,
  dedicatedTool?: DedicatedImageTool,
  studioProjectId?: string,
) {
  const params = new URLSearchParams({ scopeId, search })
  if (studioProjectId) params.set('studioProjectId', studioProjectId)
  if (dedicatedTool) params.set('dedicatedTool', dedicatedTool)
  if (productTool) params.set('productTool', productTool)
  if (cursor) params.set('cursor', cursor)
  return accountRequest<ImageCreationPage>(`${base}/creations?${params}`, undefined, 'GET', {
    signal,
  })
}
export const getImageCreation = (scopeId: string, id: string, signal?: AbortSignal) =>
  accountRequest<ImageCreation>(
    `${base}/creations/${id}?${new URLSearchParams({ scopeId })}`,
    undefined,
    'GET',
    { signal },
  )
export const updateImageCreation = (id: string, input: ImageCreationUpdate) =>
  accountRequest<ImageCreation>(`${base}/creations/${id}`, input, 'PATCH')
export const getImageDraft = (scopeId: string, context: string, signal?: AbortSignal) =>
  accountRequest<ImageCreationDraft>(
    `${base}/draft?${new URLSearchParams({ scopeId, context })}`,
    undefined,
    'GET',
    { signal },
  )
export const saveImageDraft = (
  scopeId: string,
  context: string,
  revision: number,
  data: ImageToolInput,
) =>
  accountRequest<ImageCreationDraft>(`${base}/draft`, { scopeId, context, revision, data }, 'PUT')
