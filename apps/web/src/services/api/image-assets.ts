import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import type { components } from '@opengencanvas/contracts'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type { CropUploadInput, RepaintUploadInput, ImageUploadInput } from '@/types/image-assets'

export const uploadPanoramaView = (input: CropUploadInput, blob: Blob) =>
  uploadImageEdit('panorama', input, blob)

export async function uploadCroppedImage(input: CropUploadInput, blob: Blob): Promise<ImageAsset> {
  return uploadImageEdit('crop', input, blob)
}

export async function uploadRepaintImage(
  input: RepaintUploadInput,
  blob: Blob,
): Promise<ImageAsset> {
  return uploadImageEdit('repaint', input, blob)
}

async function uploadImageEdit(
  tool: 'panorama' | 'composition' | 'crop' | 'repaint' | 'upload' | 'annotation',
  input: CropUploadInput | ImageUploadInput | components['schemas']['CompositionUploadInput'],
  blob: Blob,
): Promise<ImageAsset> {
  const form = new FormData()
  form.set('input', JSON.stringify(input))
  form.set('file', blob, `${tool}.png`)
  const response = await sessionFetch(`/api/v1/image-assets/${tool}`, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'X-OpenGenCanvas-Request': '1' },
    body: form,
  })
  if (!response.ok) {
    const data = (await response.json().catch(() => ({ error: 'internal_error' }))) as {
      error: string
    }
    throw new APIError(response.status, data.error)
  }
  return response.json() as Promise<ImageAsset>
}

export function uploadImage(input: ImageUploadInput, blob: Blob): Promise<ImageAsset> {
  return uploadImageEdit('upload', input, blob)
}

export async function uploadAgentImage(
  requestId: string,
  blob: Blob,
  signal?: AbortSignal,
): Promise<ImageAsset> {
  const form = new FormData()
  form.set('input', JSON.stringify({ requestId }))
  form.set('file', blob, 'attachment')
  const response = await sessionFetch('/api/v1/agent/images/upload', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
    headers: { 'X-OpenGenCanvas-Request': '1' },
    body: form,
  })
  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: 'internal_error' }))
    throw new APIError(response.status, body.error)
  }
  return response.json() as Promise<ImageAsset>
}
export function uploadAnnotatedImage(input: CropUploadInput, blob: Blob): Promise<ImageAsset> {
  return uploadImageEdit('annotation', input, blob)
}

export async function readImageAssetBytes(asset: ImageAsset): Promise<Uint8Array> {
  const response = await sessionFetch(asset.url, { credentials: 'same-origin', cache: 'no-store' })
  if (!response.ok) throw new Error('下载图片失败，请重试')
  return new Uint8Array(await response.arrayBuffer())
}

export const uploadLayerComposition = (
  input: components['schemas']['CompositionUploadInput'],
  blob: Blob,
) => uploadImageEdit('composition', input, blob)
