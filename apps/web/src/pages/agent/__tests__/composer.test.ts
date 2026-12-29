import { describe, expect, it } from 'vitest'
import {
  validAgentImageOrder,
  agentContent,
  agentFiles,
  agentImages,
  readAgentContent,
  renderAgentPrompt,
  parseAgentParts,
} from '@/pages/agent/utils/composer'
import type { AgentPromptPart } from '@opengencanvas/client/types/agent'

const image = {
  type: 'image' as const,
  assetId: 'aaaaaaaa-0000-4000-8000-000000000001',
  nodeId: 'aaaaaaaa-0000-4000-8000-000000000002',
}
const file = { type: 'file' as const, fileId: 'bbbbbbbb-0000-4000-8000-000000000001' }
const skill = { id: 'video-prompting', revision: 'revision', name: '视频提示词' }
describe('Agent rich prompt', () => {
  it('uses current image names for display without changing resource identities or request text', () => {
    const parts: AgentPromptPart[] = [{ type: 'text', text: '参考 ' }, image]
    const content = agentContent(
      parts,
      undefined,
      [],
      undefined,
      new Map([[image.assetId, '小猪正面.png']]),
    )
    expect(content.content?.[0]?.content?.[1]?.attrs?.label).toBe('小猪正面.png')
    expect(readAgentContent(content).parts).toEqual(parts)
    expect(renderAgentPrompt(readAgentContent(content).parts)).toBe('参考 [image 1]')
    expect(JSON.stringify(readAgentContent(content).parts)).not.toContain('小猪正面.png')
  })
  it('round trips multiline text, image and file tokens while keeping skill metadata out of the prompt', () => {
    const parts: AgentPromptPart[] = [
      { type: 'text', text: '参考\n' },
      image,
      { type: 'text', text: ' 和 ' },
      file,
      { type: 'text', text: '\n\n继续 ' },
      image,
    ]
    expect(readAgentContent(agentContent(parts, skill))).toEqual({ parts, skillIds: [skill.id] })
    expect(renderAgentPrompt(parts)).toBe('参考\n[image 1] 和 [file 1]\n\n继续 [image 1]')
    expect(agentImages(parts)).toEqual([image])
    expect(agentFiles(parts)).toEqual([file])
    expect(JSON.stringify(parts)).not.toContain('/api/')
  })
  it('preserves literal placeholder text and represents removed tokens as plain text', () => {
    const parts: AgentPromptPart[] = [{ type: 'text', text: '<script>[image 1]</script>' }]
    expect(readAgentContent(agentContent(parts)).parts).toEqual(parts)
    expect(readAgentContent(agentContent([], skill))).toEqual({ parts: [], skillIds: [skill.id] })
  })
  it('validates restored IDs without trusting browser content as authorization', () => {
    expect(parseAgentParts([image, file])).toEqual([image, file])
    expect(parseAgentParts([{ type: 'image', assetId: 'javascript:alert(1)' }])).toBeUndefined()
    expect(parseAgentParts([{ type: 'file', fileId: '../private' }])).toBeUndefined()
    expect(parseAgentParts([{ type: 'skill', id: 'unreviewed' }])).toBeUndefined()
  })
})

describe('Agent image sorting', () => {
  const second = { type: 'image' as const, assetId: 'aaaaaaaa-0000-4000-8000-000000000003' }
  const third = { type: 'image' as const, assetId: 'aaaaaaaa-0000-4000-8000-000000000004' }
  const parts: AgentPromptPart[] = [
    { type: 'text', text: '先' },
    image,
    { type: 'text', text: '然后' },
    second,
    image,
  ]
  const order = [second.assetId, image.assetId]
  it('renumbers every occurrence without moving inline tokens', () => {
    expect(renderAgentPrompt(parts, order)).toBe('先[image 2]然后[image 1][image 2]')
    expect(agentImages(parts, order)).toEqual([second, image])
    expect(readAgentContent(agentContent(parts, undefined, [], order)).parts).toEqual(parts)
    expect(JSON.stringify(agentContent(parts, undefined, [], order))).toContain('图片 2')
  })
  it('retains surviving order, appends new identities, and drops only the last reference', () => {
    expect(agentImages([...parts, third], order)).toEqual([second, image, third])
    expect(agentImages(parts.slice(0, -1), order)).toEqual([second, image])
    expect(
      agentImages(
        parts.filter((part) => part !== image),
        order,
      ),
    ).toEqual([second])
  })
  it('requires an exact permutation in saved requests', () => {
    expect(validAgentImageOrder(parts, order)).toBe(true)
    for (const invalid of [
      [],
      [image.assetId],
      [image.assetId, image.assetId],
      [third.assetId, image.assetId],
      null,
    ])
      expect(validAgentImageOrder(parts, invalid)).toBe(false)
  })
})
