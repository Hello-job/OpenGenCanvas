import type { CanvasNode } from '../document'
import type { MediaAsset } from '@/types/media'
import { memberIds } from './membership'

export function downloadableMembers(nodes: CanvasNode[], group: CanvasNode) {
  const ids = new Set(memberIds(group))
  return nodes.filter(
    (node) =>
      ids.has(node.id) &&
      ((['image', 'video', 'audio'].includes(node.type) && node.data.result) ||
        (node.type === 'text' && node.data.text.trim())),
  )
}

export async function createGroupArchive(
  members: CanvasNode[],
  load: (asset: MediaAsset) => Promise<Uint8Array>,
) {
  if (!members.length) throw new Error('组内暂无可下载内容')
  const { zipSync, strToU8 } = await import('fflate')
  const files: Record<string, Uint8Array> = {}
  for (const [index, node] of members.entries()) {
    // Filenames must exclude control characters as well as path separators.
    // eslint-disable-next-line no-control-regex
    const name = `${index + 1}-${node.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 80) || '节点'}`
    if (['image', 'video', 'audio'].includes(node.type) && node.data.result) {
      const asset = node.data.result
      const extension = {
        'image/png': 'png',
        'image/gif': 'gif',
        'image/svg+xml': 'svg',
        'image/jpeg': 'jpg',
        'image/webp': 'webp',
        'video/mp4': 'mp4',
        'audio/mpeg': 'mp3',
        'audio/wav': 'wav',
      }[asset.contentType]
      files[`${name}.${extension}`] = await load(asset)
    } else if (node.type === 'text') {
      files[`${name}.txt`] = strToU8(node.data.text)
    }
  }
  // Media is already compressed; avoid expensive recompression on the UI thread.
  return new Blob([new Uint8Array(zipSync(files, { level: 0 }))], { type: 'application/zip' })
}
