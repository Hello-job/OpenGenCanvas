import { describe, expect, it } from 'vitest'
import { applyAgentDelta, agentSnapshotIsOlder } from '@/pages/agent/utils/events'
import { responseForStep } from '@/pages/agent/utils/timeline'
import type { AgentEvent, AgentRunDetail } from '@opengencanvas/client/types/agent'

const base = {
  run: { id: 'run', eventCursor: 10 },
  steps: [{ id: 1, kind: 'model', outcome: 'pending', previewText: '已读取' }],
  messages: [],
} as unknown as AgentRunDetail
const event = {
  runId: 'run',
  sequence: 11,
  stepId: 1,
  type: 'message_delta',
  payload: { textDelta: '附件' },
} as AgentEvent

describe('real Agent stream and snapshot ordering', () => {
  it('rejects a stale child snapshot even when the waiting parent cursor has not advanced', () => {
    const current = {
      ...base,
      delegations: [{ id: 'delegation', run: { eventCursor: 12 } }],
    } as AgentRunDetail
    const stale = {
      ...base,
      delegations: [{ id: 'delegation', run: { eventCursor: 9 } }],
    } as AgentRunDetail
    expect(agentSnapshotIsOlder(current, stale)).toBe(true)
    expect(agentSnapshotIsOlder(current, base)).toBe(true)
    expect(agentSnapshotIsOlder(stale, current)).toBe(false)
  })
  it('appends each committed delta once and rejects an older in-flight snapshot', () => {
    const current = applyAgentDelta(base, event)!
    expect(current.steps[0].previewText).toBe('已读取附件')
    expect(applyAgentDelta(current, event)).toBe(current)
    expect(agentSnapshotIsOlder(current, base)).toBe(true)
    expect(agentSnapshotIsOlder(base, current)).toBe(false)
    expect(base.steps[0].previewText).toBe('已读取')
  })
  it('leaves missing snapshots and completed model checkpoints authoritative', () => {
    expect(applyAgentDelta(undefined, event)).toBeUndefined()
    expect(applyAgentDelta(base, { ...event, runId: 'other' })).toBe(base)
    const final = { ...base, steps: [{ ...base.steps[0], outcome: 'success' as const }] }
    expect(applyAgentDelta(final, event)).toBe(final)
    expect(
      applyAgentDelta(base, {
        ...event,
        type: 'phase_changed',
        payload: { ...event.payload, textDelta: undefined },
      }),
    ).toBe(base)
  })
  it('renders final replies at their original model step instead of ahead of tools', () => {
    const detail = {
      ...base,
      messages: [
        {
          id: 2,
          runId: 'run',
          role: 'assistant',
          content: { stepId: 3, text: '已保存' },
          createdAt: '',
        },
      ],
    } as AgentRunDetail
    expect(responseForStep(detail, base.steps[0])).toBe('')
    expect(responseForStep(detail, { ...base.steps[0], id: 3 })).toBe('已保存')
  })
})
