import type { CanvasNode } from '@/pages/canvas/editor/document'
import { conversationMessages as copy } from '@/i18n/messages/conversation-text'

type Part = { type: string; value?: string; children?: Part[]; url?: string }
const prefix = '#agent-node:'
const nodeFragment = /^#(?:ogc|agent)-node:/u

export function nodeHref(id: string) {
  return prefix + encodeURIComponent(id)
}

// Historical replies can contain explicit Markdown anchors. Invalid or
// unavailable internal references render as text, never as external links.
export function nodeFromHref(href: string, nodes: ReadonlyMap<string, CanvasNode>) {
  const marker = nodeFragment.exec(href)?.[0]
  if (!marker) return undefined
  try {
    return nodes.get(decodeURIComponent(href.slice(marker.length))) ?? null
  } catch {
    return null
  }
}

// Resolve IDs in parsed Markdown. Code fences, link destinations, and link text are opaque.
export function canvasMentions(nodes: ReadonlyMap<string, CanvasNode>) {
  function link(node: CanvasNode): Part {
    const title = node.name || copy.nodeTypes[node.type] || copy.node
    return {
      type: 'link',
      url: nodeHref(node.id),
      children: [{ type: 'text', value: title }],
    }
  }
  function expand(part: Part): Part[] {
    if (
      part.type === 'link' ||
      part.type === 'linkReference' ||
      part.type === 'code' ||
      part.type === 'html'
    )
      return [part]
    const text = part.value
    if (part.type === 'inlineCode' && text) {
      const node = nodes.get(text)
      return node ? [link(node)] : [part]
    }
    if (part.type !== 'text' || !text) {
      if (part.children) part.children = part.children.flatMap(expand)
      return [part]
    }
    const result: Part[] = []
    let start = 0
    for (const match of text.matchAll(/@\[node:\s*([^\]\s]+)\s*\]|[a-zA-Z0-9_-]+/gu)) {
      const node = nodes.get(match[1] ?? match[0])
      if (!node) continue
      if (start < match.index) result.push({ type: 'text', value: text.slice(start, match.index) })
      result.push(link(node))
      start = match.index + match[0].length
    }
    if (start === 0) return [part]
    if (start < text.length) result.push({ type: 'text', value: text.slice(start) })
    return result
  }
  return () => (tree: Part) => {
    expand(tree)
  }
}
