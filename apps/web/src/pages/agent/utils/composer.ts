import type { JSONContent } from '@tiptap/core'
import type { AgentPromptPart, CreativeSkill, AgentFile } from '@opengencanvas/client/types/agent'

export function agentImages(parts: AgentPromptPart[], order?: string[]) {
  const byId = new Map<string, Extract<AgentPromptPart, { type: 'image' }>>()
  for (const part of parts)
    if (part.type === 'image' && !byId.has(part.assetId)) byId.set(part.assetId, part)
  const ids = [...new Set([...(order ?? []).filter((id) => byId.has(id)), ...byId.keys()])]
  return ids.map((id) => byId.get(id)!)
}

export function validAgentImageOrder(parts: AgentPromptPart[], order: unknown): order is string[] {
  const ids = new Set(agentImages(parts).map((part) => part.assetId))
  return (
    Array.isArray(order) &&
    order.length === ids.size &&
    new Set(order).size === ids.size &&
    order.every((id) => typeof id === 'string' && ids.has(id))
  )
}

export function renderAgentPrompt(parts: AgentPromptPart[], order?: string[]) {
  const images = new Map(agentImages(parts, order).map((part, index) => [part.assetId, index + 1]))
  const files = new Map(agentFiles(parts).map((part, index) => [part.fileId, index + 1]))
  return parts
    .map((part) =>
      part.type === 'text'
        ? part.text
        : part.type === 'image'
          ? `[image ${images.get(part.assetId)}]`
          : `[file ${files.get(part.fileId)}]`,
    )
    .join('')
}

export function agentFiles(parts: AgentPromptPart[]) {
  const seen = new Set<string>()
  return parts.flatMap((part) => {
    if (part.type !== 'file' || seen.has(part.fileId)) return []
    seen.add(part.fileId)
    return [part]
  })
}

export function agentContent(
  parts: AgentPromptPart[],
  skill?: Pick<CreativeSkill, 'id' | 'name' | 'revision'>,
  files: AgentFile[] = [],
  order?: string[],
  imageNames?: ReadonlyMap<string, string>,
): JSONContent {
  const images = new Map(agentImages(parts, order).map((part, index) => [part.assetId, index + 1]))
  const names = new Map(files.map((file) => [file.id, file.name]))
  const paragraphs: JSONContent[] = [
    {
      type: 'paragraph',
      content: skill
        ? [
            {
              type: 'agentSkill',
              attrs: { id: skill.id, revision: skill.revision, label: skill.name },
            },
          ]
        : [],
    },
  ]
  for (const part of parts) {
    if (part.type === 'image')
      paragraphs.at(-1)!.content!.push({
        type: 'agentImage',
        attrs: {
          id: part.assetId,
          nodeId: part.nodeId ?? null,
          label: imageNames?.get(part.assetId) || `图片 ${images.get(part.assetId)}`,
        },
      })
    else if (part.type === 'file')
      paragraphs.at(-1)!.content!.push({
        type: 'agentFile',
        attrs: { id: part.fileId, label: names.get(part.fileId) ?? '文件' },
      })
    else
      part.text.split('\n').forEach((text, index) => {
        if (index) paragraphs.push({ type: 'paragraph', content: [] })
        if (text) paragraphs.at(-1)!.content!.push({ type: 'text', text })
      })
  }
  return { type: 'doc', attrs: { imageOrder: [...images.keys()] }, content: paragraphs }
}

export function readAgentContent(content: JSONContent) {
  const parts: AgentPromptPart[] = []
  const skillIds: string[] = []
  const append = (text: string) => {
    if (!text) return
    const last = parts.at(-1)
    if (last?.type === 'text') last.text += text
    else parts.push({ type: 'text', text })
  }
  const visit = (node: JSONContent) => {
    if (node.type === 'text') append(node.text ?? '')
    else if (node.type === 'hardBreak') append('\n')
    else if (node.type === 'agentSkill' && typeof node.attrs?.id === 'string')
      skillIds.push(node.attrs.id)
    else if (node.type === 'agentImage' && typeof node.attrs?.id === 'string')
      parts.push({
        type: 'image',
        assetId: node.attrs.id,
        ...(typeof node.attrs.nodeId === 'string' && node.attrs.nodeId
          ? { nodeId: node.attrs.nodeId }
          : {}),
      })
    else if (node.type === 'agentFile' && typeof node.attrs?.id === 'string')
      parts.push({ type: 'file', fileId: node.attrs.id })
    else node.content?.forEach(visit)
  }
  content.content?.forEach((paragraph, index) => {
    if (index) append('\n')
    visit(paragraph)
  })
  return { parts, skillIds }
}

export function parseAgentParts(value: unknown): AgentPromptPart[] | undefined {
  if (!Array.isArray(value) || value.length > 10000) return undefined
  const uuid = /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i
  const parts: AgentPromptPart[] = []
  for (const part of value) {
    if (!part || typeof part !== 'object') return undefined
    if (part.type === 'text' && typeof part.text === 'string')
      parts.push({ type: 'text', text: part.text })
    else if (
      part.type === 'image' &&
      typeof part.assetId === 'string' &&
      uuid.test(part.assetId) &&
      (part.nodeId === undefined || (typeof part.nodeId === 'string' && uuid.test(part.nodeId)))
    )
      parts.push({
        type: 'image',
        assetId: part.assetId,
        ...(part.nodeId ? { nodeId: part.nodeId } : {}),
      })
    else if (part.type === 'file' && typeof part.fileId === 'string' && uuid.test(part.fileId))
      parts.push({ type: 'file', fileId: part.fileId })
    else return undefined
  }
  return parts
}
