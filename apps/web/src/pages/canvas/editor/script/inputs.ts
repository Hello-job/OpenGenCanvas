import { canConnect, type CanvasDocument, type CanvasNode } from '@/pages/canvas/editor/document'
import { changeScript } from '@/pages/canvas/editor/script/document'
import type { MediaAsset } from '@/types/media'
import type { AgentCatalog } from '@opengencanvas/client/types/agent'

export const scriptVideoFrames = 8

export type ScriptInputKind = 'text' | 'image' | 'video' | 'audio'
export type ScriptInputReference = {
  edgeId: string
  nodeId: string
  kind: ScriptInputKind
  name: string
  text?: string
  media?: MediaAsset
  ready: boolean
}
export type ScriptInputTemplate = 'story' | 'video' | 'character'

export function scriptInputReferences(
  document: CanvasDocument,
  nodeId: string,
): ScriptInputReference[] {
  const nodes = new Map(document.nodes.map((node) => [node.id, node]))
  return document.edges
    .filter((edge) => edge.target === nodeId && !edge.derived)
    .sort((left, right) => left.order - right.order)
    .flatMap((edge) => {
      const node = nodes.get(edge.source)
      if (!node || !['text', 'image', 'video', 'audio'].includes(node.type)) return []
      const kind = node.type as ScriptInputKind
      const media = kind !== 'text' && !node.data.layerComposition ? node.data.result : undefined
      return [
        {
          edgeId: edge.id,
          nodeId: node.id,
          kind,
          name: node.name,
          ...(kind === 'text' ? { text: node.data.text } : {}),
          ...(media ? { media } : {}),
          ready: kind === 'text' ? !!node.data.text.trim() : !!media,
        },
      ]
    })
}

export function scriptInputCandidates(document: CanvasDocument, nodeId: string) {
  return document.nodes.filter(
    (node) =>
      ['text', 'image', 'video', 'audio'].includes(node.type) &&
      canConnect(document, node.id, nodeId),
  )
}

export function scriptInputMention(reference: ScriptInputReference) {
  return `@${reference.name}`
}

// This mirrors the server's authorized projection. It is a preview, not an admission authority.
export function scriptInputSubmission(document: CanvasDocument, nodeId: string) {
  const script = document.nodes.find((node) => node.id === nodeId)?.data.script
  const references = scriptInputReferences(document, nodeId)
  const inputCount = document.edges.filter((edge) => edge.target === nodeId).length
  const media = references.filter(
    (reference) => reference.kind === 'image' || reference.kind === 'video',
  )
  const videoUnderstanding =
    script?.draft?.videoUnderstanding ??
    document.nodes.find((node) => node.id === nodeId)?.data.scriptView?.generator
      ?.videoUnderstanding ??
    'native'
  const videoCount = media.filter((ref) => ref.kind === 'video').length
  const imageCount = media.reduce(
    (count, ref) =>
      count +
      (ref.kind === 'video' ? (videoUnderstanding === 'frames' ? scriptVideoFrames : 0) : 1),
    0,
  )
  let textIndex = 0
  let mediaIndex = 0
  const brief = [
    script?.brief.trim() ?? '',
    ...references.map((reference) => {
      if (reference.kind === 'text')
        return reference.text?.trim()
          ? `参考文本 ${++textIndex}（${reference.name}）\n${reference.text.trim()}`
          : ''
      if (reference.kind === 'image' || reference.kind === 'video')
        return `参考${reference.kind} ${++mediaIndex}（${reference.name}）[node:${reference.nodeId} asset:${reference.media?.id ?? ''}]`
      return ''
    }),
  ]
    .filter(Boolean)
    .join('\n\n')
  const reason = !script
    ? '脚本节点已删除'
    : inputCount !== references.length
      ? '输入引用已失效，请移除后重新添加'
      : references.some((reference) => reference.kind === 'audio')
        ? '暂不支持音频理解，请移除音频引用'
        : media.some((reference) => !reference.ready)
          ? '请先为参考节点添加图片或视频'
          : media.filter((reference) => reference.kind === 'video').length > 2 || imageCount > 32
            ? '最多引用 2 段视频，图片与视频采样画面合计最多 32 张'
            : [...brief].length > 8000
              ? '脚本要求与参考文本合计最多 8000 字'
              : !brief && !media.length
                ? '请填写剧情或添加参考内容'
                : undefined
  return {
    brief,
    references,
    imageCount,
    videoCount,
    videoUnderstanding,
    canSubmit: !reason,
    reason,
  }
}

export function scriptModelsForInput(
  models: AgentCatalog['models'],
  imageCount: number,
  videoCount = 0,
  videoUnderstanding: 'native' | 'frames' = 'native',
) {
  return models.filter(
    (model) =>
      (imageCount === 0 || (model.supportsImages && (model.maxImages ?? 4) >= imageCount)) &&
      (videoCount === 0 ||
        videoUnderstanding === 'frames' ||
        (model.supportsVideos && (model.maxVideos ?? 0) >= videoCount)),
  )
}

export function createScriptInputTemplate(
  document: CanvasDocument,
  nodeId: string,
  kind: ScriptInputTemplate,
) {
  const source = document.nodes.find((node) => node.id === nodeId)
  if (source?.type !== 'script' || !source.data.script) throw new Error('脚本节点已删除')
  const doc = source.data.script
  const specifications: { type: ScriptInputKind; name: string; text?: string; prompt?: string }[] =
    kind === 'story'
      ? [{ type: 'text', name: '故事参考', text: '雨夜，一位旅人在车站收到一封没有署名的信。' }]
      : kind === 'video'
        ? [{ type: 'video', name: '视频参考' }]
        : [
            { type: 'image', name: '角色 1', prompt: '填写第一位角色的形象设定' },
            { type: 'image', name: '角色 2', prompt: '填写第二位角色的形象设定' },
          ]
  if (
    document.nodes.length + specifications.length > 1000 ||
    document.edges.length + specifications.length > 4000
  )
    throw new Error('画布节点或连接数量已达上限')
  const occupied = document.nodes.filter((node) => node.position.x < source.position.x)
  const top = Math.max(
    source.position.y,
    ...occupied.map((node) => node.position.y + (node.size?.height ?? 300) + 40),
  )
  const nodes: CanvasNode[] = specifications.map((item, index) => ({
    id: crypto.randomUUID(),
    type: item.type,
    schemaVersion: 1,
    name: item.name,
    position: { x: source.position.x - 440, y: top + index * 340 },
    size: { width: 360, height: item.type === 'text' ? 200 : 280 },
    data: { text: item.text ?? '', prompt: item.prompt ?? '' },
  }))
  const nextOrder =
    Math.max(
      -1,
      ...document.edges.filter((edge) => edge.target === nodeId).map((edge) => edge.order),
    ) + 1
  const graph: CanvasDocument = {
    nodes,
    edges: nodes.map((node, index) => ({
      id: crypto.randomUUID(),
      source: node.id,
      target: nodeId,
      order: nextOrder + index,
    })),
  }
  return {
    graph,
    script: changeScript(doc, doc),
    inputIds: nodes.map((node) => node.id),
  }
}
