import type { PromptPart } from '@/pages/canvas/editor/prompt'
import type { ScriptAsset } from '@/types/script'

type Binding = { asset: ScriptAsset; nodeId: string }

// These references still carry script asset identities, before canvas node binding.
export function scriptAssetMentions(prompt: string, assets: ScriptAsset[]): PromptPart[] {
  const parts: PromptPart[] = []
  const text = (value: string) => {
    const last = parts.at(-1)
    if (last?.type === 'text') last.text += value
    else parts.push({ type: 'text', text: value })
  }
  const aliases = assets
    .flatMap((asset) => [asset.name, asset.id].map((name) => ({ token: `@${name}`, id: asset.id })))
    .sort((a, b) => b.token.length - a.token.length)
  const quotes: Record<string, string> = { '“': '”', '「': '」', '『': '』', '"': '"' }
  let closing = ''
  for (let offset = 0; offset < prompt.length;) {
    const char = prompt[offset]
    if (closing) {
      text(char)
      if (char === closing && prompt[offset - 1] !== '\\') closing = ''
      offset++
      continue
    }
    if (quotes[char]) {
      closing = quotes[char]
      text(char)
      offset++
      continue
    }
    const match = aliases.find((item) => prompt.startsWith(item.token, offset))
    if (match) {
      parts.push({ type: 'reference', nodeId: match.id })
      offset += match.token.length
    } else {
      text(char)
      offset++
    }
  }
  return parts
}

export function scriptTrackAssetIds(prompt: string, assets: ScriptAsset[], structured: string[]) {
  return [
    ...new Set([
      ...structured,
      ...scriptAssetMentions(prompt, assets).flatMap((part) =>
        part.type === 'reference' ? [part.nodeId] : [],
      ),
    ]),
  ]
}

// Keep canvas identities until edges decide image order. Spoken quotes retain their words.
export function scriptPromptParts(prompt: string, bindings: Binding[]): PromptPart[] {
  if (!bindings.length) return [{ type: 'text', text: prompt }]
  const parts: PromptPart[] = []
  const kinds = { character: '角色', scene: '场景', prop: '道具' }
  const nodes = new Map(bindings.map(({ asset, nodeId }) => [asset.id, nodeId]))
  for (const { asset, nodeId } of bindings) {
    parts.push(
      { type: 'text', text: `${kinds[asset.kind]}「${asset.name}」参考` },
      { type: 'reference', nodeId },
      { type: 'text', text: '。\n' },
    )
  }
  parts.push({ type: 'text', text: '\n' })
  return [
    ...parts,
    ...scriptAssetMentions(
      prompt,
      bindings.map((b) => b.asset),
    ).map((part) => (part.type === 'text' ? part : { ...part, nodeId: nodes.get(part.nodeId)! })),
  ]
}
