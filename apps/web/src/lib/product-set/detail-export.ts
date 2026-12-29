import type { ImageToolTask } from '@opengencanvas/client/types/image-tool'
import { readImageToolAsset } from '@/lib/image-tool/services/image-tool'

export function detailPageLayout(tasks: ImageToolTask[]) {
  const ordered = [...tasks].sort((a, b) => (a.productSet?.index ?? 0) - (b.productSet?.index ?? 0))
  const first = ordered[0]
  if (
    !first?.productSet ||
    first.productSet.tool !== 'detail-page' ||
    ordered.length !== first.productSet.total ||
    ordered.some(
      (task, index) =>
        task.productSet?.batchId !== first.productSet?.batchId ||
        task.productSet?.index !== index + 1 ||
        task.status !== 'succeeded' ||
        !task.result ||
        task.result.width <= 0 ||
        task.result.height <= 0,
    )
  )
    throw new Error('详情页模块尚未完整归档')
  const width = Math.min(2048, first.result!.width)
  let height = 0
  const items = ordered.map((task) => {
    const item = {
      task,
      y: height,
      height: Math.max(1, Math.round((task.result!.height * width) / task.result!.width)),
    }
    height += item.height
    return item
  })
  if (height > 24000) throw new Error('长图尺寸过大，请分别下载模块')
  return { width, height, items }
}

export async function downloadDetailPage(tasks: ImageToolTask[]) {
  const layout = detailPageLayout(tasks)
  const canvas = document.createElement('canvas')
  canvas.width = layout.width
  canvas.height = layout.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('当前浏览器无法导出长图')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  try {
    for (const item of layout.items) {
      const bitmap = await createImageBitmap(await readImageToolAsset(item.task.result!.url))
      try {
        context.drawImage(bitmap, 0, item.y, layout.width, item.height)
      } finally {
        bitmap.close()
      }
    }
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (value) => (value ? resolve(value) : reject(new Error('长图导出失败'))),
        'image/png',
      ),
    )
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `OpenGenCanvas-detail-${tasks[0].productSet!.batchId}.png`
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}
