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

// Only resolve unique aliases. Never guess between two similarly named inputs.
export function recognizeReferences(
  parts: PromptPart[],
  references: PromptReference[],
): PromptPart[] | undefined {
  const aliases = new Map<string, string>()
  function add(name: string, id: string) {
    const key = name.trim().toLowerCase()
    if (!key || key.length > 200) return
    aliases.set(key, aliases.has(key) && aliases.get(key) !== id ? '' : id)
  }
  for (const { node, placeholder, label } of references) {
    if (!node.data.result) continue
    add(node.name, node.id)
    add(node.name.replace(/\.[a-z0-9]{2,5}$/i, ''), node.id)
    add(label, node.id)
    add(placeholder, node.id)
    const index = placeholder.match(/\d+/)?.[0]
    for (const prefix of node.type === 'image'
      ? ['参考图', '图', '图片', 'image ']
      : ['视频', 'video '])
      add(prefix + index, node.id)
  }
  const names = [...aliases.keys()]
    .filter((n) => aliases.get(n))
    .sort((a, b) => b.length - a.length)
  if (!names.length) return
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(
    '(?:@)?(' +
      names.map(escape).join('|') +
      ')(?:\\.(?:png|jpe?g|webp|mp4|mov|webm))?(?![a-z0-9_])',
    'gi',
  )
  let found = false
  const result: PromptPart[] = []
  for (const part of parts) {
    if (part.type === 'reference') {
      result.push(part)
      continue
    }
    let offset = 0
    for (const match of part.text.matchAll(pattern)) {
      if (
        match.index &&
        /[a-z0-9_]/i.test(part.text[match.index - 1]) &&
        /^[a-z0-9_]/i.test(match[0])
      )
        continue
      if (match.index > offset)
        result.push({ type: 'text', text: part.text.slice(offset, match.index) })
      result.push({ type: 'reference', nodeId: aliases.get(match[1].toLowerCase())! })
      found = true
      offset = match.index + match[0].length
    }
    if (offset < part.text.length) result.push({ type: 'text', text: part.text.slice(offset) })
  }
  return found ? result : undefined
}
