import { describe, expect, it } from 'vitest'
import { buildAgentFeedSegments } from '@/pages/agent/open-ai-canvas/agent-operation-feed'
import { sourceOperation } from '@/pages/agent/open-ai-canvas/adapter'
import { agentFeed } from '@/pages/agent/utils/feed'
import type { AgentFeedRecord } from '@/pages/agent/utils/feed'
import type { AgentRunDetail } from '@openmera/client/types/agent'

describe('imported Agent event feed', () => {
  it('groups real reasoning separately and keeps replay stable', () => {
    const items = [
      { id: '1', role: 'assistant', reasoning: true, text: '核对画布' },
      { id: '2', role: 'assistant', reasoning: true, text: '确认模型' },
      { id: '3', role: 'assistant', text: '开始生成' },
    ]
    const result = buildAgentFeedSegments(items)
    expect(result.map((item) => item.kind)).toEqual(['reasoning', 'message'])
    expect(result[0].key).toBe('1')
  })
  it('projects persisted reasoning before the answer without treating it as assistant prose', () => {
    const detail = {
      run: { id: 'run', status: 'succeeded' },
      steps: [
        {
          id: 1,
          kind: 'model',
          reasoningText: '先核对已有任务',
          previewText: '已完成',
          outcome: 'success',
        },
      ],
      messages: [],
    } as unknown as AgentRunDetail
    const result = agentFeed(detail, [], [])
    expect(result.map((item) => item.kind)).toEqual(['reasoning', 'message'])
  })
  it('never treats an admission receipt as completed generation', () => {
    const item = {
      id: '1',
      step: { name: 'generate_media', outcome: 'pending' },
      media: { status: 'approved', kind: 'image', generation: { status: 'processing' } },
    } as AgentFeedRecord
    expect(sourceOperation(item, []).detail.eventType).toBe('tool_started')
    expect(sourceOperation(item, []).detail.publicSummary).toBe('图片生成中')
    expect(sourceOperation(item, [], '保存冲突').detail.eventType).toBe('tool_failed')
  })
})
