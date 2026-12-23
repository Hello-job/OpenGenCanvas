import { describe, expect, it } from 'vitest'
import { samplePoll, validatePoll } from '../utils/manifest-poll'
import { buildCustomMedia, customMediaDraft } from '../utils/custom-media'

describe('声明式视频轮询', () => {
  it('支持任务 ID 路径和查询参数两种传法，保留导入的调度配置', () => {
    expect(() => validatePoll(samplePoll())).not.toThrow()
    const poll = {
      ...samplePoll(),
      path: '/tasks',
      idQuery: 'task_id',
      stagePath: 'data.phase',
      stages: { waiting: 'queued' },
    }
    const draft = customMediaDraft()
    draft.protocol = 'manifest'
    draft.manifest = JSON.stringify({ ...JSON.parse(draft.manifest), poll })
    expect(buildCustomMedia(draft).manifest?.poll).toEqual(poll)
  })
  it('拒绝重复占位、无效路径、冲突的任务参数、缺失终态及非法状态', () => {
    for (const overrides of [
      { path: '/tasks/{id}/{id}' },
      { path: '/tasks' },
      { idQuery: 'task_id' },
      { path: '/tasks', idQuery: 'invalid.name' },
      { statusPath: 'data..status' },
      { states: { success: 'completed' } },
      { states: { failed: 'failed' } },
      { states: { ...samplePoll().states, invalid: 'finished' } },
    ]) {
      expect(() =>
        validatePoll({ ...samplePoll(), ...overrides } as ReturnType<typeof samplePoll>),
      ).toThrow(/轮询/)
    }
  })
})
