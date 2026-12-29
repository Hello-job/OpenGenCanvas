import { describe, expect, it } from 'vitest'
import {
  agentSessionTitle,
  agentStatus,
  publicText,
  stepStatus,
  taskContinuation,
} from '@/pages/agent/utils/presentation'
import type { AgentRun, AgentTodo } from '@opengencanvas/client/types/agent'

describe('execution presentation follows authoritative outcomes', () => {
  it('cleans attachment markers in titles without removing ordinary bracketed text', () => {
    expect(agentSessionTitle('[image 1] 给这个猪变成野猪')).toBe('给这个猪变成野猪')
    expect(agentSessionTitle('对比 [image 1] 和 [image 2]\n [file 1] 的内容')).toBe(
      '对比 和 的内容',
    )
    expect(agentSessionTitle('[image 1] [image 2]')).toBe('图片创作')
    expect(agentSessionTitle('[file 1]')).toBe('附件创作')
    expect(agentSessionTitle('解释 [1]、[image processing] 和 [草稿]')).toBe(
      '解释 [1]、[image processing] 和 [草稿]',
    )
    expect(agentSessionTitle('  ')).toBe('')
  })
  it('does not call a completed error tool successful or a pending model a retry', () => {
    expect(stepStatus({ outcome: 'error', result: { isError: true } })).toBe('error')
    expect(stepStatus({ outcome: 'uncertain', result: null })).toBe('uncertain')
    expect(stepStatus({ outcome: 'pending', result: null })).toBe('running')
  })
  it('shows stopping only while active and preserves unknown terminal results', () => {
    expect(
      agentStatus({ status: 'running', phase: 'thinking', stopRequested: false } as AgentRun),
    ).toBe('思考中')
    expect(
      agentStatus({ status: 'running', phase: 'thinking', stopRequested: true } as AgentRun),
    ).toBe('停止中')
    expect(agentStatus({ status: 'uncertain', stopRequested: true } as AgentRun)).toBe('结果未知')
  })
  it('renders public text only and prepares explicit task continuation', () => {
    expect(
      publicText({
        content: [
          { type: 'thinking', thinking: 'private' },
          { type: 'text', text: '公开回复' },
        ],
      }),
    ).toBe('公开回复')
    expect(taskContinuation({ title: '分镜', id: 'task-id' } as AgentTodo)).toContain('task-id')
  })
})
