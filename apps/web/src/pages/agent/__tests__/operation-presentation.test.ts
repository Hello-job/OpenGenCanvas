import { describe, expect, it } from 'vitest'
import {
  mediaSummary,
  operationPending,
  operationFailed,
  operationTargets,
  operationCategory,
} from '@/pages/agent/utils/operation-presentation'
import type { RunTimelineEntry } from '@/pages/agent/utils/feed'
import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'

const request = {
  id: 'media',
  kind: 'image',
  status: 'approved',
  canvasId: 'canvas',
  canvasNodeId: 'node',
  generation: { status: 'succeeded' },
  canvasResultState: 'waiting',
} as AgentMediaRequest
const record = (media: AgentMediaRequest) =>
  ({
    id: 'step',
    role: 'tool',
    step: { name: 'ogc_create_media', outcome: 'pending' },
    media,
  }) as RunTimelineEntry

describe('operation receipts', () => {
  it('waits for canvas save after generation, including after reloading a completed tool', () => {
    const item = record(request)
    item.step.outcome = 'success'
    expect(operationPending(item)).toBe(true)
    expect(mediaSummary(request)).toBe('图片已生成，等待画布保存')
    const saved = { ...request, canvasResultState: 'saved' as const }
    expect(mediaSummary(saved)).toBe('图片已保存到画布')
    expect(operationPending(record(saved))).toBe(false)
  })
  it('keeps unknown billing outcomes and replaced nodes out of the success state', () => {
    const unknown = {
      ...request,
      generation: { ...request.generation!, status: 'uncertain' as const },
    }
    expect(operationFailed(record(unknown))).toBe(true)
    expect(operationPending(record(unknown))).toBe(false)
    expect(mediaSummary(unknown)).toBe('图片生成结果未知')
    expect(mediaSummary({ ...request, canvasResultState: 'superseded' })).toBe(
      '节点已有新任务，素材保留',
    )
  })
  it('does not report reading node metadata as viewing an image', () => {
    const item = {
      id: 'read',
      role: 'tool',
      step: { name: 'ogc_read_canvas', outcome: 'success' },
    } as RunTimelineEntry
    expect(operationCategory(item)).toBe('read')
    expect(operationTargets(item)).toEqual([])
    expect(operationTargets(record(request))).toEqual([{ id: 'node', title: '查看图片' }])
  })
})
