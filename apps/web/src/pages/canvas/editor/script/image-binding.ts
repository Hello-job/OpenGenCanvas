import {
  changeScript,
  scriptAssetMedia,
  scriptCharacterMedia,
  scriptReferenceFrame,
} from './document'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { ScriptDocument } from '@/types/script'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type { MediaAsset } from '@/types/media'

export type ScriptImageTarget = { assetId?: string; shotId?: string }
export const scriptImageDragType = 'application/x-opengencanvas-script-image'

export function isScriptImage(asset: MediaAsset): asset is ImageAsset {
  return ['image/png', 'image/jpeg', 'image/webp'].includes(asset.contentType)
}
export function scriptImageBinding(doc: ScriptDocument, target: ScriptImageTarget) {
  if (!target.assetId && !target.shotId) throw new Error('请选择一个图片目标')
  if (target.assetId) {
    const asset = doc.assets.find((a) => a.id === target.assetId)
    if (!asset) throw new Error('资产已删除')
    if (target.shotId) {
      const shot = doc.shots.find((s) => s.id === target.shotId)
      if (!shot) throw new Error('镜头已删除')
      if (asset.kind !== 'character' || !shot.assetIds.includes(asset.id))
        throw new Error('此角色不在当前镜头中')
      if (Object.hasOwn(shot.characterImages ?? {}, asset.id))
        return shot.characterImages![asset.id] ?? { assetId: undefined, imageNodeId: undefined }
    }
    return { assetId: asset.assetId, imageNodeId: asset.imageNodeId }
  }
  const shot = doc.shots.find((s) => s.id === target.shotId)
  if (!shot) throw new Error('镜头已删除')
  return shot.referenceFrame ?? { assetId: undefined, imageNodeId: undefined }
}
export function scriptImageFingerprint(doc: ScriptDocument, target: ScriptImageTarget) {
  const binding = scriptImageBinding(doc, target)
  const override =
    target.shotId && target.assetId
      ? doc.shots.find((shot) => shot.id === target.shotId)?.characterImages
      : undefined
  return JSON.stringify([
    binding.assetId,
    binding.imageNodeId,
    override && Object.hasOwn(override, target.assetId!) ? override[target.assetId!] : 'shared',
  ])
}
export function scriptImageMedia(
  doc: ScriptDocument,
  target: ScriptImageTarget,
  nodes: CanvasNode[],
  media: MediaAsset[] = [],
) {
  const binding = scriptImageBinding(doc, target)
  const shot = target.shotId ? doc.shots.find((shot) => shot.id === target.shotId)! : undefined
  const result = shot
    ? target.assetId
      ? scriptCharacterMedia(
          shot,
          doc.assets.find((asset) => asset.id === target.assetId)!,
          nodes,
          media,
        )
      : scriptReferenceFrame(shot, nodes, media)
    : scriptAssetMedia(
        { ...binding, id: '', kind: 'character', name: '', description: '' },
        nodes,
        media,
      )
  return result && isScriptImage(result) ? result : undefined
}
export function bindScriptImage(
  doc: ScriptDocument,
  target: ScriptImageTarget,
  image: ImageAsset | undefined,
  nodes: CanvasNode[],
  expected?: string,
) {
  const fingerprint = scriptImageFingerprint(doc, target)
  if (expected !== undefined && fingerprint !== expected)
    throw new Error('参考图已经更新，本次操作未覆盖新绑定')
  const linked =
    image &&
    nodes.find(
      (n) => n.type === 'image' && !n.data.layerComposition && n.data.result?.id === image.id,
    )
  const binding = image ? { assetId: image.id, imageNodeId: linked?.id } : undefined
  return changeScript(doc, {
    ...doc,
    assets:
      target.assetId && !target.shotId
        ? doc.assets.map((a) =>
            a.id === target.assetId
              ? { ...a, assetId: binding?.assetId, imageNodeId: binding?.imageNodeId }
              : a,
          )
        : doc.assets,
    shots: target.shotId
      ? doc.shots.map((s) =>
          s.id === target.shotId
            ? target.assetId
              ? {
                  ...s,
                  characterImages: { ...s.characterImages, [target.assetId]: binding ?? null },
                }
              : { ...s, referenceFrame: binding }
            : s,
        )
      : doc.shots,
  })
}
export function resetScriptCharacterImage(doc: ScriptDocument, target: ScriptImageTarget) {
  scriptImageBinding(doc, target)
  if (!target.assetId || !target.shotId) throw new Error('请选择镜头角色')
  return changeScript(doc, {
    ...doc,
    shots: doc.shots.map((shot) => {
      if (shot.id !== target.shotId) return shot
      const images = { ...shot.characterImages }
      delete images[target.assetId!]
      return { ...shot, characterImages: Object.keys(images).length ? images : undefined }
    }),
  })
}
export function readScriptImageDrag(value: string) {
  try {
    const payload: unknown = JSON.parse(value)
    if (!payload || typeof payload !== 'object') return null
    const p = payload as Record<string, unknown>
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (
      typeof p.nodeId !== 'string' ||
      !uuid.test(p.nodeId) ||
      typeof p.mediaId !== 'string' ||
      !uuid.test(p.mediaId) ||
      (typeof p.assetId !== 'string' && typeof p.shotId !== 'string') ||
      (p.assetId !== undefined && (typeof p.assetId !== 'string' || !uuid.test(p.assetId))) ||
      (p.shotId !== undefined && (typeof p.shotId !== 'string' || !uuid.test(p.shotId)))
    )
      return null
    return {
      nodeId: p.nodeId,
      mediaId: p.mediaId,
      assetId: p.assetId as string | undefined,
      shotId: p.shotId as string | undefined,
    }
  } catch {
    return null
  }
}
