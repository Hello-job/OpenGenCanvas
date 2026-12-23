import { canvasToBlob } from '../export/download'
import { useContext, useRef, useState } from 'react'
import { PersistenceContext } from '@/pages/canvas/components/context'
import { uploadImage } from '@/services/api/image-assets'
import { EditorImageCache } from './editor-image-cache'
export function useEditorImages() {
  const save = useContext(PersistenceContext),
    [imageCache] = useState(() => new EditorImageCache())
  const receipts = useRef(new WeakMap<Blob, Parameters<typeof uploadImage>[0]>())
  const upload = async (blob: Blob) => {
    if (!save) throw new Error('保存服务不可用')
    let input = receipts.current.get(blob)
    if (!input) {
      input = { ...(await save.controller.beforeOperation()), requestId: crypto.randomUUID() }
      receipts.current.set(blob, input)
    }
    try {
      return await uploadImage(input, blob)
    } catch (e) {
      await save.controller.rejectExternalWrite(e)
      throw e
    }
  }
  async function rasterize(url: string) {
    const image = await imageCache.load(url)
    if (image.naturalWidth * image.naturalHeight > 36000000) throw new Error('图片尺寸过大')
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法读取图片')
    ctx.drawImage(image, 0, 0)
    const blob = await canvasToBlob(canvas, 'image/png')
    if (!blob) throw new Error('图层导出失败')
    return blob
  }
  async function uploadMedia(file: File) {
    if (!['image/svg+xml', 'image/gif'].includes(file.type)) return (await upload(file)).url
    const url = URL.createObjectURL(file)
    try {
      return (await upload(await rasterize(url))).url
    } finally {
      URL.revokeObjectURL(url)
    }
  }
  return {
    imageCache,
    loadImage: imageCache.load,
    upload,
    uploadMedia,
    rasterize,
  }
}
export type EditorImages = ReturnType<typeof useEditorImages>
