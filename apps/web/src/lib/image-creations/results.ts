import { zipSync } from 'fflate'
import { readImageToolAsset } from '@/lib/image-tool/services/image-tool'
import { downloadDetailPage } from '@/lib/product-set/detail-export'
import type {
  ImageCreation,
  ImageCreationVersion,
} from '@opengencanvas/client/types/image-creations'
import { imageToolTaskActive } from '@/lib/image-tool/generation'

export const creationResult = (creation: ImageCreation) =>
  creation.versions.find((version) => version.id === creation.finalVersionId) ??
  creation.versions[0]
export const versionComplete = (version: ImageCreationVersion) =>
  version.tasks.length > 0 &&
  version.tasks.every((task) => task.status === 'succeeded' && task.result)
export const creationActive = (creation: ImageCreation) =>
  creation.versions.some((version) => version.tasks.some(imageToolTaskActive))
export const creationTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export async function downloadCreation(version: ImageCreationVersion) {
  if (!versionComplete(version)) throw new Error('图片尚未全部归档')
  const files: Record<string, Uint8Array> = {}
  for (const [index, task] of version.tasks.entries()) {
    const blob = await readImageToolAsset(task.result!.url)
    const extension = blob.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'
    files[`${String(index + 1).padStart(2, '0')}.${extension}`] = new Uint8Array(
      await blob.arrayBuffer(),
    )
  }
  const archive = zipSync(files, { level: 0 })
  const url = URL.createObjectURL(
    new Blob([archive.buffer as ArrayBuffer], { type: 'application/zip' }),
  )
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `OpenGenCanvas-V${version.number}.zip`
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
export function downloadCreationLongImage(version: ImageCreationVersion) {
  if (version.template.productTool !== 'detail-page') throw new Error('该版本不支持长图导出')
  // Export uses the selected version's slot order, including inherited members, without rewriting tasks.
  return downloadDetailPage(
    version.tasks.map((task, index) => ({
      ...task,
      productSet: {
        ...task.productSet!,
        batchId: version.id,
        index: index + 1,
        total: version.tasks.length,
      },
    })),
  )
}
