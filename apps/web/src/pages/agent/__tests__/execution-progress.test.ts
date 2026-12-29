import { expect, it } from 'vitest'
import { executionProgress } from '@/pages/agent/utils/execution-progress'
import type {
  AgentRunDetail,
  AgentStep,
  AgentMediaRequest,
  AgentCanvasOperation,
  AgentInteraction,
} from '@opengencanvas/client/types/agent'

const step = (id: number, name: string, outcome: AgentStep['outcome'] = 'success') =>
  ({ id, name, kind: 'tool', outcome, callId: `call-${id}` }) as AgentStep
const detail = (steps: AgentStep[], status = 'running', phase = 'tool') =>
  ({
    run: { id: 'run', status, phase },
    steps,
    messages: [],
    interactions: [],
  }) as unknown as AgentRunDetail
const media = (stepId: number, state: string, canvasResultState?: string) =>
  ({
    id: `media-${stepId}`,
    stepId,
    status: 'approved',
    kind: 'image',
    permissionMode: 'automatic',
    canvasId: canvasResultState ? 'canvas' : undefined,
    canvasResultState,
    generation: { status: state },
  }) as AgentMediaRequest

it('does not confuse accepted tool calls with completed generation or canvas saves', () => {
  const d = detail([step(1, 'ogc_create_media')])
  expect(executionProgress(d, [], []).rows[0]).toMatchObject({
    state: 'waiting',
    status: '结果待核对',
  })
  expect(executionProgress(d, [media(1, 'processing')], []).completed).toBe(0)
  expect(executionProgress(d, [media(1, 'succeeded', 'waiting')], []).rows[0]).toMatchObject({
    state: 'waiting',
    status: '图片已生成，等待画布保存',
  })
  expect(executionProgress(d, [media(1, 'succeeded', 'saved')], []).completed).toBe(1)
  expect(executionProgress(d, [media(1, 'succeeded')], []).completed).toBe(1)
})

it('retains unresolved batch results instead of letting one successful item complete the step', () => {
  const d = detail([step(1, 'ogc_create_media_batch')])
  const good = media(1, 'succeeded')
  const bad = { ...media(1, 'uncertain'), id: 'second' }
  const p = executionProgress(d, [good, bad], [])
  expect(p.completed).toBe(0)
  expect(p.rows).toHaveLength(1)
  expect(p.rows[0]).toMatchObject({ state: 'attention', status: '1/2 已完成 · 需要处理' })
})

it('shows separate question, approval and confirmed canvas save states', () => {
  const d = detail([step(1, 'request_user_input'), step(2, 'ogc_propose_edits')])
  d.interactions = [
    { id: 'q', stepId: 1, status: 'pending', questions: [] } as unknown as AgentInteraction,
  ]
  const op = {
    stepId: 2,
    status: 'pending',
    permissionMode: 'manual',
    kind: 'edit',
  } as AgentCanvasOperation
  expect(executionProgress(d, [], [op]).rows.map((row) => row.status)).toEqual([
    '等你回答',
    '等待批准',
  ])
  d.interactions[0].status = 'answered'
  expect(executionProgress(d, [], [{ ...op, status: 'applied' }]).completed).toBe(2)
})

it('includes completed planning steps and preserves failures, cancelled and interrupted outcomes', () => {
  const d = detail(
    [
      step(1, 'get_todo_list'),
      step(2, 'update_todo_list'),
      { ...step(3, 'read_skill_file'), result: { isError: true } },
      step(4, 'canvas_read_text', 'pending'),
      step(5, 'list_available_models', 'cancelled'),
    ],
    'interrupted',
    'finished',
  )
  const p = executionProgress(d, [], [])
  expect(p.completed).toBe(2)
  expect(p.rows.map((row) => row.state)).toEqual([
    'completed',
    'completed',
    'attention',
    'attention',
    'cancelled',
  ])
  expect(p.headline).toBe('运行中断')
})

it('reports model activity after tool completion and never pretends stale pending work finished', () => {
  const d = detail([step(1, 'read_skill_file')], 'running', 'responding')
  expect(executionProgress(d, [], []).headline).toBe('整理回复')
  const p = executionProgress(
    detail([step(1, 'get_media_result', 'pending')], 'succeeded', 'finished'),
    [],
    [],
  )
  expect(p.headline).toBe('执行结束 · 有未解决步骤')
  expect(p.completed).toBe(0)
})

it('folds only a confirmed correction while retaining its successful successor', () => {
  const failed = { ...step(1, 'read_skill_file', 'error'), errorCode: 'invalid_tool_arguments' }
  const fixed = step(2, 'read_skill_file')
  const d = detail([failed, fixed])
  d.messages = [
    {
      id: 1,
      runId: 'run',
      createdAt: '2026-11-12T08:00:00Z',
      role: 'assistant',
      content: {
        content: [
          { type: 'toolCall', id: failed.callId, arguments: { path: 'guide.md' } },
          { type: 'toolCall', id: fixed.callId, arguments: { path: 'guide.md' } },
        ],
      },
    },
  ] as AgentRunDetail['messages']
  expect(executionProgress(d, [], []).rows.map((row) => row.item.step.id)).toEqual([2])
  d.messages = []
  expect(executionProgress(d, [], []).rows.map((row) => row.item.step.id)).toEqual([1, 2])
})

it('keeps a failed bookkeeping receipt visible even when its checkpoint says success', () => {
  const d = detail([{ ...step(1, 'update_todo_list'), result: { isError: true } }])
  expect(executionProgress(d, [], []).rows[0]?.state).toBe('attention')
})
