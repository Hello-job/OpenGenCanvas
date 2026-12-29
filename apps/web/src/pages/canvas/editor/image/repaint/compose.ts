import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
export async function composeImageWithTransparentMask(
  sourceImageUrl: string,
  maskCanvas: HTMLCanvasElement,
) {
  const response = await sessionFetch(sourceImageUrl)
  if (!response.ok) {
    throw new Error('图片加载失败')
  }

  const blobUrl = URL.createObjectURL(await response.blob())
  try {
    const source = new Image()
    source.crossOrigin = 'anonymous'
    source.src = blobUrl
    await source.decode()

    const output = document.createElement('canvas')
    output.width = source.naturalWidth || source.width
    output.height = source.naturalHeight || source.height
    const context = output.getContext('2d')
    if (!context) {
      throw new Error('图片合成失败')
    }

    context.drawImage(source, 0, 0, output.width, output.height)
    context.globalCompositeOperation = 'destination-out'
    context.drawImage(
      maskCanvas,
      0,
      0,
      maskCanvas.width,
      maskCanvas.height,
      0,
      0,
      output.width,
      output.height,
    )
    context.globalCompositeOperation = 'source-over'

    const result = await new Promise<Blob | null>((resolve) => output.toBlob(resolve, 'image/png'))
    if (!result) {
      throw new Error('图片导出失败')
    }
    return result
  } finally {
    URL.revokeObjectURL(blobUrl)
  }
}
