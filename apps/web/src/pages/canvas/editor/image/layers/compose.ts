import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import { layerURL, type LayerComposition } from './document'

// Decode every referenced layer or fail. Missing assets must never become a successful partial merge.
export async function composeLayers(doc: LayerComposition): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = doc.width
  canvas.height = doc.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法创建合成画布')
  for (const layer of doc.layers) {
    if (!layer.visible || layer.opacity === 0) continue
    const response = await sessionFetch(layerURL(layer.assetId), {
      credentials: 'same-origin',
      cache: 'no-store',
    })
    if (!response.ok) throw new Error('图层加载失败，请重试')
    const url = URL.createObjectURL(await response.blob())
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      const w = layer.width * doc.width,
        h = layer.height * doc.height
      ctx.save()
      ctx.globalAlpha = layer.opacity
      ctx.translate(
        (layer.x + layer.width / 2) * doc.width,
        (layer.y + layer.height / 2) * doc.height,
      )
      ctx.rotate((layer.rotation * Math.PI) / 180)
      ctx.scale(layer.flipX ? -1 : 1, layer.flipY ? -1 : 1)
      ctx.drawImage(img, -w / 2, -h / 2, w, h)
      ctx.restore()
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('图层合成失败')
  return blob
}
