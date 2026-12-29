import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type { VideoAsset } from '@/types/video-tool'
import { previewSize } from '@opengencanvas/client/lib/models/parameters'
import { prepareToolCanvas } from './tool-canvas'

export function prepareImageToolCanvas(scopeId: string, name: string, asset: ImageAsset) {
  return prepareToolCanvas(
    scopeId,
    name,
    {
      id: crypto.randomUUID(),
      type: 'image',
      schemaVersion: 1,
      name: '原图',
      position: { x: 80, y: 100 },
      size: previewSize(undefined, [], asset),
      zIndex: 0,
      data: { text: '', prompt: '', assetId: asset.id },
    },
    (saved) => saved.data.assetId === asset.id,
  )
}

export function prepareVideoReverseCanvas(scopeId: string, asset: VideoAsset) {
  return prepareVideoToolCanvas(scopeId, '提示词反推', asset)
}

export function prepareVideoToolCanvas(scopeId: string, name: string, asset: VideoAsset) {
  return prepareToolCanvas(
    scopeId,
    name,
    {
      id: crypto.randomUUID(),
      type: 'video',
      schemaVersion: 1,
      name: '原视频',
      position: { x: 80, y: 100 },
      size: previewSize(undefined, [], asset),
      zIndex: 0,
      data: { text: '', prompt: '', assetId: asset.id },
    },
    (saved) => saved.type === 'video' && saved.data.assetId === asset.id,
  )
}
