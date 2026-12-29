import { videoReferences as videoMessages } from '@/i18n/messages/video-references'
import type { components } from '@opengencanvas/contracts'
import { canConnect, type CanvasDocument, type CanvasNode } from './document'
import { removeEdges } from './commands'
import { inferPromptReferences } from './prompt-inference'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'

export type PromptPart = components['schemas']['CanvasPromptPart']
export type PromptReference = { node: CanvasNode; label: string; placeholder: string }

export function promptReferences(document: CanvasDocument, target: string): PromptReference[] {
  const byId = new Map(document.nodes.map((node) => [node.id, node]))
  const assets = { image: new Map<string, number>(), video: new Map<string, number>() }
  return document.edges
    .filter((edge) => edge.target === target && !edge.derived)
    .sort((a, b) => a.order - b.order)
    .flatMap((edge) => {
      const node = byId.get(edge.source)
      if (!node || !node.data.result || (node.type !== 'image' && node.type !== 'video')) return []
      const kind = node.type
      const key = node.data.result?.id ?? node.id
      const index = assets[kind].get(key) ?? assets[kind].size + 1
      assets[kind].set(key, index)
      return [
        {
          node,
          label: `${kind === 'image' ? '图片' : '视频'} ${index}`,
          placeholder: `[${kind} ${index}]`,
        },
      ]
    })
}

export function renderPrompt(parts: PromptPart[], references: PromptReference[]) {
  const labels = new Map(references.map((ref) => [ref.node.id, ref.placeholder]))
  return parts
    .map((part) => (part.type === 'text' ? part.text : (labels.get(part.nodeId) ?? '')))
    .join('')
}

export function promptParts(node: CanvasNode, references: PromptReference[] = []): PromptPart[] {
  const parts = node.data.promptParts
  if (!parts) return inferPromptReferences(node.data.prompt, references)
  // Agent prefixes store their separator as a separate part (formerly a newline).
  // Typed breaks belong to the body text and must survive editing.
  for (let i = 1; parts[i - 1]?.type === 'reference'; i += 2) {
    const separator = parts[i]
    const body = parts[i + 1]
    if (separator?.type !== 'text' || !body) break
    if (body.type === 'text' && (separator.text === '\n' || separator.text === ' ')) {
      return [...parts.slice(0, i), { type: 'text', text: ' ' + body.text }, ...parts.slice(i + 2)]
    }
    if (separator.text !== ' ') break
  }
  return parts
}

// Edges own ordering. Parts own the positions of mentions in the sentence. Both commit together.
export function reconcilePrompts(
  document: CanvasDocument,
  previous?: CanvasDocument,
): CanvasDocument {
  let changed = false
  const nodes = document.nodes.map((node) => {
    const references = promptReferences(document, node.id)
    let sourceParts = node.data.promptParts
    const before = previous?.nodes.find((item) => item.id === node.id)
    if (!sourceParts && before && before.data.prompt === node.data.prompt) {
      const priorReferences = promptReferences(previous!, node.id)
      const keys = (refs: PromptReference[]) =>
        refs.map((ref) => `${ref.node.id}:${ref.placeholder}`).join('|')
      if (keys(priorReferences) !== keys(references)) {
        const inferred = promptParts(before, priorReferences)
        if (inferred.some((part) => part.type === 'reference')) sourceParts = inferred
      }
    }
    if (!sourceParts) return node
    const ids = new Set(references.map((ref) => ref.node.id))
    const parts = sourceParts.filter((part) => part.type === 'text' || ids.has(part.nodeId))
    const prompt = renderPrompt(parts, references)
    if (
      sourceParts === node.data.promptParts &&
      parts.length === sourceParts.length &&
      prompt === node.data.prompt
    )
      return node
    changed = true
    return { ...node, data: { ...node.data, promptParts: parts, prompt } }
  })
  return changed ? { ...document, nodes } : document
}

export function referenceIssue(
  document: CanvasDocument,
  target: string,
  source: CanvasNode,
  model?: ModelTemplate,
) {
  const existing = document.edges.some(
    (edge) => edge.source === source.id && edge.target === target && !edge.derived,
  )
  if (!existing && !canConnect(document, source.id, target)) return '无法引用此节点'
  if (!source.data.result) return '节点尚无可用素材'
  if (!model || !model.canGenerate) return '请先选择可用模型'
  if (source.type !== 'image' && source.type !== 'video') return '模型不支持此类素材'
  const refs = promptReferences(document, target)
  const sameKind = refs.filter((ref) => ref.node.type === source.type)
  if (!existing && sameKind.some((ref) => ref.node.data.result?.id === source.data.result?.id))
    return '此素材已引用'
  if (!existing && model.kind === 'video') {
    const mode = document.nodes.find((n) => n.id === target)?.data.authoring?.videoMode
    if (mode === 'final' || (mode === 'frames' && source.type !== 'image'))
      return videoMessages.blocked
    if (mode === 'frames' && sameKind.length >= 2) return videoMessages.framesFull
    if (mode === 'edit' && source.type === 'video' && sameKind.length) return videoMessages.editFull
    if (
      source.type === 'video' &&
      source.data.result.contentType === 'video/mp4' &&
      model.supportsSeedanceDraft
    ) {
      const ms = source.data.result.durationMs
      if (ms && (ms < (mode === 'edit' ? 4000 : 2000) || ms > 30000))
        return videoMessages.invalidVideo
    }
  }
  const max = (source.type === 'image' ? model.maxImages : model.maxVideos) ?? 0
  if (max === 0 || (source.type === 'video' && model.kind !== 'video')) return '模型不支持此类素材'
  if (
    !existing &&
    new Set(sameKind.map((ref) => ref.node.data.result?.id ?? ref.node.id)).size >= max
  )
    return `最多引用 ${max} 个${source.type === 'image' ? '图片' : '视频'}`
  return undefined
}

export function editPrompt(
  document: CanvasDocument,
  target: string,
  parts: PromptPart[],
  model?: ModelTemplate,
): CanvasDocument {
  const node = document.nodes.find((item) => item.id === target)
  if (!node || (node.type !== 'image' && node.type !== 'video' && node.type !== 'audio'))
    return document
  const previous = new Set(
    promptParts(node, promptReferences(document, target)).flatMap((part) =>
      part.type === 'reference' ? [part.nodeId] : [],
    ),
  )
  const next = new Set(parts.flatMap((part) => (part.type === 'reference' ? [part.nodeId] : [])))
  if (
    !previous.size &&
    !next.size &&
    parts.map((part) => (part.type === 'text' ? part.text : '')).join('') === node.data.prompt
  )
    return document
  let result = removeEdges(
    document,
    document.edges
      .filter(
        (edge) => edge.target === target && previous.has(edge.source) && !next.has(edge.source),
      )
      .map((edge) => edge.id),
  )
  for (const id of next) {
    if (result.edges.some((edge) => edge.target === target && edge.source === id && !edge.derived))
      continue
    const source = result.nodes.find((item) => item.id === id)
    const issue = source ? referenceIssue(result, target, source, model) : '引用节点已删除'
    if (issue) throw new Error(issue)
    if (result.edges.length >= 4000) throw new Error('画布连接数量已达上限')
    result = {
      ...result,
      edges: [
        ...result.edges,
        {
          id: crypto.randomUUID(),
          source: id,
          target,
          order:
            Math.max(
              -1,
              ...result.edges.filter((edge) => edge.target === target).map((edge) => edge.order),
            ) + 1,
        },
      ],
    }
  }
  result = {
    ...result,
    nodes: result.nodes.map((item) =>
      item.id === target
        ? {
            ...item,
            data: {
              ...item.data,
              promptParts: next.size ? parts : undefined,
              prompt: renderPrompt(parts, promptReferences(result, target)),
            },
          }
        : item,
    ),
  }
  return result
}

export function remapPromptParts<T extends { promptParts?: PromptPart[] }>(
  data: T,
  ids: Map<string, string>,
): T {
  if (!data.promptParts) return data
  return {
    ...data,
    promptParts: data.promptParts.flatMap((part): PromptPart[] =>
      part.type === 'text'
        ? [part]
        : ids.has(part.nodeId)
          ? [{ type: 'reference', nodeId: ids.get(part.nodeId)! }]
          : [],
    ),
  }
}
