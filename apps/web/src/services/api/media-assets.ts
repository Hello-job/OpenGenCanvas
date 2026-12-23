import { sessionFetch } from '@openmera/client/services/api/session-fetch'
import { APIError, accountRequest } from '@openmera/client/services/api/auth'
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
export async function uploadCanvasMedia(input: MediaUploadInput, blob: Blob): Promise<MediaAsset> {
  const form = new FormData()
  form.set('input', JSON.stringify(input))
  form.set(
    'file',
    blob,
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
    headers: { 'X-OpenMera-Request': '1' },
    body: form,
  })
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
  return response.json() as Promise<MediaAsset>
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
) {
  const query = new URLSearchParams({ scopeId, kind })
  if (cursor) query.set('cursor', cursor)
  return accountRequest<MediaLibraryPage>(`media-assets?${query}`, undefined, 'GET', { signal })
}
