import { describe, expect, it } from 'vitest'
import {
  operationSummary,
  operationPending,
  operationFailed,
} from '@/pages/agent/utils/operation-presentation'
import { agentFeed } from '@/pages/agent/utils/feed'
import type { RunTimelineEntry } from '@/pages/agent/utils/feed'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'

describe('Agent step receipts', () => {
  it('groups real reasoning separately and keeps replay stable', () => {
    const detail = {
      run: { id: 'r', status: 'running' },
      steps: [
        { id: 1, kind: 'model', reasoningText: '核对画布' },
        { id: 2, kind: 'model', reasoningText: '确认模型', previewText: '开始生成' },
      ],
      messages: [],
    } as unknown as AgentRunDetail
    const result = agentFeed(detail, [], [])
    expect(result.map((item) => item.kind)).toEqual(['reasoning', 'message'])
    expect(result[0].key).toBe('r:1:reasoning')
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
      step: { name: 'ogc_create_media', outcome: 'pending' },
      media: { status: 'approved', kind: 'image', generation: { status: 'processing' } },
    } as RunTimelineEntry
    expect(operationPending(item)).toBe(true)
    expect(operationSummary(item)).toBe('图片生成中')
    const failed = { ...item, operation: { status: 'conflict' } } as RunTimelineEntry
    expect(operationFailed(failed)).toBe(true)
    expect(operationSummary(failed)).toBe('画布保存冲突')
  })
})
