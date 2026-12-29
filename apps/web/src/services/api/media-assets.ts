import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import { APIError, accountRequest } from '@opengencanvas/client/services/api/auth'
import type { MediaLibraryPage, MediaKind, MediaAsset, MediaUploadInput } from '@/types/media'
export async function getCanvasMediaUpload(
  canvasId: string,
  requestId: string,
): Promise<MediaAsset | null> {
  try {
    return await accountRequest<MediaAsset>(
      `media-assets/uploads/${requestId}?canvasId=${encodeURIComponent(canvasId)}`,
    )
  } catch (cause) {
    if (cause instanceof APIError && cause.status === 404) return null
    throw cause
  }
}
const partOffsets = new WeakMap<MediaUploadInput, number>()
const partSize = 4 * 1024 * 1024
const finalized = new WeakSet<MediaUploadInput>()
export type UploadObserver = {
  progress?: (percent: number) => void
  refresh?: () => Promise<Partial<MediaUploadInput>>
}
export const discardMediaParts = (requestId: string) =>
  accountRequest<void>(
    'media-assets/uploads/' + encodeURIComponent(requestId) + '/parts',
    {},
    'DELETE',
  )
export async function uploadCanvasMedia(
  input: MediaUploadInput,
  blob: Blob,
  signal?: AbortSignal,
  observer?: UploadObserver,
): Promise<MediaAsset> {
  const split = input.kind === 'video' && input.purpose === 'upload' && blob.size > partSize
  let recovery = 0
  for (;;) {
    const offset = partOffsets.get(input) ?? 0
    if (split && offset + partSize >= blob.size && observer?.refresh && !finalized.has(input)) {
      const access = await observer.refresh()
      if (
        access.sessionId !== input.sessionId ||
        access.leaseGeneration !== input.leaseGeneration ||
        access.canvasId !== input.canvasId ||
        access.scopeId !== input.scopeId
      )
        throw new Error('画布编辑资格已改变，请重新上传')
      Object.assign(input, access)
      finalized.add(input)
    }
    const form = new FormData()
    if (split) {
      form.set('offset', String(offset))
      form.set('total', String(blob.size))
    }
    form.set('input', JSON.stringify(input))
    form.set(
      'file',
      split ? blob.slice(offset, offset + partSize) : blob,
      input.kind === 'video'
        ? 'video.mp4'
        : input.kind === 'audio'
          ? blob.type === 'audio/wav'
            ? 'audio.wav'
            : 'audio.mp3'
          : 'frame.png',
    )
    const response = await sessionFetch('/api/v1/media-assets/upload', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'X-OpenGenCanvas-Request': '1' },
      body: form,
      signal,
    })
    if (split && (response.status === 202 || response.status === 409)) {
      const result = (await response.clone().json()) as { nextOffset?: number }
      const next = result.nextOffset
      if (
        next !== undefined &&
        Number.isInteger(next) &&
        next >= 0 &&
        next < blob.size &&
        next % partSize === 0 &&
        (next > offset || ++recovery <= 1)
      ) {
        partOffsets.set(input, next)
        observer?.progress?.(Math.floor((100 * next) / blob.size))
        continue
      }
      if (response.ok) throw new Error('上传进度异常，请重试')
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => ({ error: 'internal_error' }))) as {
        error: string
      }
      throw new APIError(
        response.status,
        body.error === 'invalid_image_asset'
          ? 'invalid_media_asset'
          : body.error === 'image_upload_conflict'
            ? 'media_upload_conflict'
            : body.error,
      )
    }
    observer?.progress?.(100)
    partOffsets.delete(input)
    return response.json() as Promise<MediaAsset>
  }
}

export async function readMediaAssetBytes(asset: MediaAsset): Promise<Uint8Array> {
  const response = await sessionFetch(asset.url, { credentials: 'same-origin', cache: 'no-store' })
  if (!response.ok) throw new Error('下载素材失败，请重试')
  return new Uint8Array(await response.arrayBuffer())
}

export function listMediaAssets(
  scopeId: string,
  kind: MediaKind,
  cursor: string | null,
  signal?: AbortSignal,
  collection?: string,
) {
  const query = new URLSearchParams({ scopeId, kind })
  if (collection) query.set('collection', collection)
  if (cursor) query.set('cursor', cursor)
  return accountRequest<MediaLibraryPage>(`media-assets?${query}`, undefined, 'GET', { signal })
}

export async function extractCanvasPDF(file: File, signal?: AbortSignal): Promise<string> {
  if (file.size > 20 * 1024 * 1024) throw new Error('PDF 文件不能超过 20 MB')
  const form = new FormData()
  form.set('file', file)
  const response = await sessionFetch('/api/v1/media-assets/pdf-text', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'X-OpenGenCanvas-Request': '1' },
    body: form,
    signal,
  })
  if (!response.ok) throw new Error('无法读取 PDF，请检查文件是否含可选文字、加密或超过长度限制')
  return ((await response.json()) as { text: string }).text
}
