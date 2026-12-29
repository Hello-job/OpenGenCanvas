import type { SavedNode } from '@/types/canvas'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'

/** Read-only contact sheet; only server-authorized assets may become a preview. */
export function canvasPreview(nodes: readonly SavedNode[]) {
  const images = new Map<string, ImageAsset>()
  for (const node of nodes) {
    const result = node.result
    if (
      result &&
      (result.contentType === 'image/png' ||
        result.contentType === 'image/jpeg' ||
        result.contentType === 'image/webp')
    )
      images.set(result.id, result)
    for (const asset of node.directorAssets ?? []) images.set(asset.id, asset)
  }
  return {
    images: [...images.values()]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, 3),
    text: nodes.find((node) => node.type === 'text' && node.data.text.trim())?.data.text ?? '',
    nodes: nodes.slice(0, 3).map(({ id, name }) => ({ id, name })),
    empty: nodes.length === 0,
  }
}
