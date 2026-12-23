import type { JSONContent } from '@tiptap/core'
import type { PromptPart, PromptReference } from './prompt'

export function toPromptContent(parts: PromptPart[], references: PromptReference[]): JSONContent {
  const refs = new Map(references.map((reference) => [reference.node.id, reference]))
  const paragraphs: JSONContent[] = [{ type: 'paragraph', content: [] }]
  for (const part of parts) {
    if (part.type === 'reference') {
      const reference = refs.get(part.nodeId)
      if (reference)
        paragraphs
          .at(-1)!
          .content!.push({ type: 'mention', attrs: { id: part.nodeId, label: reference.label } })
    } else {
      part.text.split('\n').forEach((text, index) => {
        if (index) paragraphs.push({ type: 'paragraph', content: [] })
        if (text) paragraphs.at(-1)!.content!.push({ type: 'text', text })
      })
    }
  }
  return { type: 'doc', content: paragraphs }
}

export function fromPromptContent(content: JSONContent): PromptPart[] {
  const parts: PromptPart[] = []
  const text = (value: string) => {
    if (!value) return
    const last = parts.at(-1)
    if (last?.type === 'text') last.text += value
    else parts.push({ type: 'text', text: value })
  }
  const inline = (node: JSONContent) => {
    if (node.type === 'text') text(node.text ?? '')
    else if (node.type === 'hardBreak') text('\n')
    else if (node.type === 'mention' && typeof node.attrs?.id === 'string')
      parts.push({ type: 'reference', nodeId: node.attrs.id })
    else node.content?.forEach(inline)
  }
  content.content?.forEach((paragraph, index) => {
    if (index) text('\n')
    inline(paragraph)
  })
  return parts
}
