import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import { accountRequest, APIError } from '@opengencanvas/client/services/api/auth'
import type {
  ImageTemplateAdminPage,
  ImageTemplateConfig,
  ImageTemplateDetail,
  ImageTemplateSaveInput,
  ImageTemplateAction,
} from '@opengencanvas/client/types/image-creations'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'

const base = 'admin/image-templates'
export const listImageTemplatesAdmin = (
  search: string,
  status: string,
  page: number,
  signal?: AbortSignal,
) =>
  accountRequest<ImageTemplateAdminPage>(
    `${base}?${new URLSearchParams({ search, status, page: String(page) })}`,
    undefined,
    'GET',
    { signal },
  )
export const getImageTemplateAdmin = (id: string, signal?: AbortSignal) =>
  accountRequest<ImageTemplateDetail>(`${base}/${encodeURIComponent(id)}`, undefined, 'GET', {
    signal,
  })
export const saveImageTemplate = (id: string | undefined, input: ImageTemplateSaveInput) =>
  accountRequest<ImageTemplateConfig>(
    id ? `${base}/${encodeURIComponent(id)}` : base,
    input,
    id ? 'PUT' : 'POST',
  )
export const publishImageTemplate = (id: string, input: ImageTemplateAction) =>
  accountRequest<ImageTemplateConfig>(
    `${base}/${encodeURIComponent(id)}/publication`,
    input,
    'POST',
  )
export async function uploadTemplateCover(file: File) {
  const body = new FormData()
  body.append('requestId', crypto.randomUUID())
  body.append('file', file)
  const response = await sessionFetch('/api/v1/admin/image-template-covers', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-OpenGenCanvas-Request': '1' },
    body,
  })
  const result = await response.json()
  if (!response.ok) throw new APIError(response.status, result.error ?? 'internal_error')
  return result as ImageAsset
}

export function templateCoverSrc(url: string) {
  return url.startsWith('/image-templates/') ? `${import.meta.env.BASE_URL}${url.slice(1)}` : url
}
