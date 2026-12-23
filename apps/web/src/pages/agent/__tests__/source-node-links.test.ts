import { describe, expect, it } from 'vitest'
import { rewriteAgentNodeLinks } from '@/pages/agent/components/conversation/chat-ui'
import type { CanvasResourceReference } from '@/pages/agent/open-ai-canvas/types'

const id = '140af034-f0ec-4a1e-9f1f-3d11d9eeb658'
const references = [
  { nodeId: id, sourceType: 'image', title: '图片节点' },
] as CanvasResourceReference[]

describe('authorized canvas node references', () => {
  it('renders a complete node token once without exposing its wrapper', () => {
    const result = rewriteAgentNodeLinks(`已保存：@[node: ${id}]`, references)
    expect(result).not.toContain('@[node:')
    expect(result.match(/\[图片节点\]/g)).toHaveLength(1)
    expect(result.match(new RegExp(id, 'g'))).toHaveLength(1)
  })
  it('preserves existing links, fenced code, and unknown UUID references', () => {
    const original = `[原链接](https://example.test/${id})\n\`\`\`\n@[node: ${id}]\n\`\`\`\n@[node: 00000000-0000-4000-8000-000000000000]`
    expect(rewriteAgentNodeLinks(original, references)).toBe(original)
  })
})
