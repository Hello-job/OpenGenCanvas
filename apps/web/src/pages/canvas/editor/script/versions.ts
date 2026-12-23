import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { MediaAsset } from '@/types/media'

type ScriptView = NonNullable<CanvasNode['data']['scriptView']>
export type ScriptMediaVersion = NonNullable<ScriptView['mediaVersions']>[number]
type ScriptOutputBinding = NonNullable<ScriptView['outputBindings']>[number]
export type ResolvedScriptMediaVersion = ScriptMediaVersion & {
  media?: MediaAsset
  node?: CanvasNode
  isActive: boolean
}

export function scriptViewValue(source: CanvasNode): ScriptView {
  return source.data.scriptView ?? { mode: 'script', hiddenColumns: [], filters: [] }
}

function matchesKind(media: MediaAsset, kind: 'image' | 'video') {
  return media.contentType.startsWith(`${kind}/`)
}

// The published client exposes version selection but not a complete producer.
// Here identity is the archived media ID, never an empty task or draft node ID.
function discoveredVersions(source: CanvasNode, nodes: CanvasNode[]): ScriptMediaVersion[] {
  const versions: ScriptMediaVersion[] = []
  const bindings: ScriptOutputBinding[] = [...(source.data.scriptView?.outputBindings ?? [])]
  const groups = nodes
    .filter((node) => node.data.group?.scriptSource?.nodeId === source.id)
    .sort(
      (a, b) =>
        (a.data.group!.scriptSource!.sequence ?? 0) - (b.data.group!.scriptSource!.sequence ?? 0),
    )
  for (const group of groups) {
    const origin = group.data.group!.scriptSource!
    if (origin.kind !== 'image' && origin.kind !== 'video') continue
    group.data.group!.members.forEach((id, index) => {
      bindings.push({
        nodeId: id,
        shotId: origin.itemIds[index],
        kind: origin.kind as 'image' | 'video',
        ...(origin.sourceImageVersionIds?.[index]
          ? { sourceImageVersionId: origin.sourceImageVersionIds[index]! }
          : {}),
      })
    })
  }
  for (const binding of bindings) {
    const node = nodes.find((item) => item.id === binding.nodeId)
    const media = node?.data.result
    const shotId = binding.shotId
    if (
      !node ||
      node.type !== binding.kind ||
      node.data.layerComposition ||
      !media ||
      !matchesKind(media, binding.kind) ||
      !source.data.script?.shots.some((shot) => shot.id === shotId)
    )
      continue
    const sourceImageVersionId = binding.sourceImageVersionId
    versions.push({
      id: media.id,
      shotId,
      kind: binding.kind,
      nodeId: node.id,
      assetId: media.id,
      createdAt: media.createdAt,
      ...(sourceImageVersionId ? { sourceImageVersionId } : {}),
    })
  }
  return versions
}

export function bindScriptOutputs(
  source: CanvasNode,
  nodes: CanvasNode[],
  bindings: ScriptOutputBinding[],
): ScriptView {
  const view = reconcileScriptMediaVersions(source, nodes) ?? scriptViewValue(source)
  const existing = (view.outputBindings ?? []).filter(
    (binding) =>
      nodes.some((node) => node.id === binding.nodeId) ||
      !(view.mediaVersions ?? []).some(
        (version) =>
          version.nodeId === binding.nodeId &&
          version.shotId === binding.shotId &&
          version.kind === binding.kind,
      ),
  )
  if (existing.length + bindings.length > 300)
    throw new Error('脚本输出关联已达 300 条上限，请清理已归档的旧输出节点')
  return { ...view, outputBindings: [...existing, ...bindings] }
}

function versionKey(version: ScriptMediaVersion) {
  return `${version.shotId}:${version.kind}:${version.id}`
}

function mergedScriptMediaVersions(source: CanvasNode, nodes: CanvasNode[]) {
  const view = scriptViewValue(source)
  const stored = view.mediaVersions ?? []
  const seen = new Set(stored.map(versionKey))
  const additions = discoveredVersions(source, nodes).filter((version) => {
    const key = versionKey(version)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return additions.length ? { ...view, mediaVersions: [...stored, ...additions] } : null
}

export function reconcileScriptMediaVersions(source: CanvasNode, nodes: CanvasNode[]) {
  const merged = mergedScriptMediaVersions(source, nodes)
  if ((merged?.mediaVersions.length ?? 0) > 300) throw new Error('脚本版本记录已达 300 条上限')
  return merged
}

export function scriptMediaVersions(
  source: CanvasNode,
  nodes: CanvasNode[],
  shotId: string,
  kind: 'image' | 'video',
): ResolvedScriptMediaVersion[] {
  const view = mergedScriptMediaVersions(source, nodes) ?? scriptViewValue(source)
  const versions = (view.mediaVersions ?? []).filter(
    (version) => version.shotId === shotId && version.kind === kind,
  )
  const selection = view.activeVersions?.find((item) => item.shotId === shotId)
  const active =
    (kind === 'image' ? selection?.imageVersionId : selection?.videoVersionId) ??
    versions.at(-1)?.id
  return versions.map((version) => {
    const node = nodes.find((item) => item.id === version.nodeId && item.type === kind)
    const media = [
      ...(source.data.scriptAssets ?? []),
      ...nodes.flatMap((item) =>
        item.data.result && !item.data.layerComposition ? [item.data.result] : [],
      ),
    ].find((asset) => asset.id === version.assetId && matchesKind(asset, kind))
    return { ...version, media, node, isActive: version.id === active }
  })
}

export function activeScriptMediaVersion(
  source: CanvasNode,
  nodes: CanvasNode[],
  shotId: string,
  kind: 'image' | 'video',
) {
  return scriptMediaVersions(source, nodes, shotId, kind).find((version) => version.isActive)
}

export function selectScriptMediaVersion(
  source: CanvasNode,
  nodes: CanvasNode[],
  shotId: string,
  kind: 'image' | 'video',
  id: string,
): ScriptView {
  if (!source.data.script?.shots.some((shot) => shot.id === shotId)) throw new Error('镜头已删除')
  const version = scriptMediaVersions(source, nodes, shotId, kind).find((item) => item.id === id)
  if (!version?.media) throw new Error('此版本的素材不可用，请刷新后重试')
  const view = reconcileScriptMediaVersions(source, nodes) ?? scriptViewValue(source)
  const current = view.activeVersions?.find((item) => item.shotId === shotId)
  const selection = {
    ...current,
    shotId,
    ...(kind === 'image' ? { imageVersionId: id } : { videoVersionId: id }),
  }
  return {
    ...view,
    activeVersions: [
      ...(view.activeVersions ?? []).filter((item) => item.shotId !== shotId),
      selection,
    ],
  }
}
