import type { PromptPart, PromptReference } from './prompt'

// Resolve only numbered markers backed by current inputs; never infer IDs from text.
export function inferPromptReferences(text: string, references: PromptReference[]): PromptPart[] {
  const byLabel = new Map(
    references.filter((ref) => ref.node.data.result).map((ref) => [ref.placeholder, ref.node.id]),
  )
  const marker = /\[(image|video)\s+(\d+)\]|\b(image|video)\s+(\d+)\b|(?:参考图|图片|图)\s*(\d+)/gi
  const parts: PromptPart[] = []
  let offset = 0
  for (const match of text.matchAll(marker)) {
    const kind = (match[1] ?? match[3] ?? 'image').toLowerCase()
    const index = Number(match[2] ?? match[4] ?? match[5])
    const nodeId = byLabel.get(`[${kind} ${index}]`)
    if (!nodeId) continue
    if (match.index > offset) parts.push({ type: 'text', text: text.slice(offset, match.index) })
    parts.push({ type: 'reference', nodeId })
    offset = match.index + match[0].length
  }
  if (offset < text.length) parts.push({ type: 'text', text: text.slice(offset) })
  return parts
}
