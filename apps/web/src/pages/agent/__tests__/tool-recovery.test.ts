import { describe, expect, it } from 'vitest'
import { recoveredToolSteps } from '@/pages/agent/utils/tool-recovery'
import { agentFeed } from '@/pages/agent/utils/feed'
import type { AgentRunDetail, AgentStep, AgentInteraction } from '@opengencanvas/client/types/agent'

const taskId = '24e1f8a0-0000-4000-8000-000000000001'
function fixture(changes: unknown[], items: unknown[]): AgentRunDetail {
  return {
    run: { id: 'run', status: 'succeeded' },
    messages: [
      {
        role: 'assistant',
        content: { content: [{ type: 'toolCall', id: 'failed', arguments: { changes } }] },
      },
    ],
    steps: [
      {
        id: 1,
        callId: 'failed',
        kind: 'tool',
        name: 'update_todo_list',
        outcome: 'error',
        errorCode: 'invalid_tool_arguments',
        result: { isError: true },
      },
      {
        id: 2,
        callId: 'success',
        kind: 'tool',
        name: 'update_todo_list',
        outcome: 'success',
        result: { details: { items } },
      },
    ],
  } as unknown as AgentRunDetail
}

describe('confirmed tool recovery', () => {
  it('folds corrected placeholder dependencies using the durable plan receipt, including reload', () => {
    const detail = fixture(
      [{ title: '包装计划', dependsOn: ['TBD'] }],
      [{ id: taskId, title: '包装计划', status: 'pending', dependsOn: [] }],
    )
    expect(recoveredToolSteps(detail).map((step) => step.id)).toEqual([1])
    expect(agentFeed(detail, [], [])).toEqual([])
    expect(recoveredToolSteps(JSON.parse(JSON.stringify(detail)))).toHaveLength(1)
  })
  it('retains failures when only another task or one part of a batch succeeded', () => {
    const detail = fixture(
      [
        { taskId, status: 'completed' },
        { title: '交付核对', status: 'completed' },
      ],
      [
        { id: taskId, status: 'completed' },
        { title: '交付核对', status: 'pending' },
      ],
    )
    expect(recoveredToolSteps(detail)).toEqual([])
    expect(agentFeed(detail, [], [])).toHaveLength(1)
  })
  it('never treats completed images or an empty plan as a recovered plan', () => {
    const detail = fixture([{ title: '包装计划', status: 'in_progress' }], [])
    detail.steps.push({ id: 3, name: 'ogc_create_media', outcome: 'success' } as AgentStep)
    expect(recoveredToolSteps(detail)).toEqual([])
  })
  it('retains lost real dependencies, wrong artifacts and ambiguous targets', () => {
    for (const change of [
      { title: '包装计划', dependsOn: [taskId] },
      { title: '包装计划', artifactId: 'old-artifact' },
      { status: 'completed' },
    ]) {
      expect(
        recoveredToolSteps(
          fixture(
            [change],
            [
              {
                id: taskId,
                title: '包装计划',
                status: 'completed',
                dependsOn: [],
                artifactId: 'new-artifact',
              },
            ],
          ),
        ),
      ).toEqual([])
    }
    expect(
      recoveredToolSteps(
        fixture(
          [{ title: '重复' }],
          [
            { id: 'a', title: '重复' },
            { id: 'b', title: '重复' },
          ],
        ),
      ),
    ).toEqual([])
  })
  it('requires a later successful receipt and original arguments', () => {
    const detail = fixture([{ taskId, status: 'completed' }], [{ id: taskId, status: 'completed' }])
    expect(recoveredToolSteps(detail)).toHaveLength(1)
    detail.steps[1].result!.isError = true
    expect(recoveredToolSteps(detail)).toEqual([])
    detail.steps[1].result!.isError = false
    detail.messages = []
    expect(recoveredToolSteps(detail)).toEqual([])
  })
  it('recognizes a corrected question once it is durably awaiting an answer', () => {
    const detail = fixture([], [])
    detail.steps[0].name = 'request_user_input'
    detail.steps[1].name = 'request_user_input'
    detail.steps[1].outcome = 'pending'
    detail.messages[0].content.content = [
      { type: 'toolCall', id: 'failed', arguments: { questions: [{ id: 'style' }] } },
    ]
    detail.interactions = [
      { stepId: 2, status: 'pending', questions: [{ id: 'style' }] },
    ] as AgentInteraction[]
    expect(recoveredToolSteps(detail)).toHaveLength(1)
    detail.interactions[0].questions[0].id = 'unrelated'
    expect(recoveredToolSteps(detail)).toEqual([])
  })
})
