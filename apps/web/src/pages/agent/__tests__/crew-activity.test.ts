import { describe, it, expect } from 'vitest'
import type {
  AgentCanvasOperation,
  AgentMediaRequest,
  AgentRunDetail,
  AgentTodoList,
} from '@opengencanvas/client/types/agent'
import {
  canvasChanges,
  canvasReceipt,
  meetingCue,
  shotCue,
  shotSummary,
} from '../utils/crew-activity'

const run = { id: 'current', status: 'running', phase: 'model' }
function detail(role?: string, status = 'running', direction?: string) {
  return {
    run: { ...run },
    steps: [],
    delegations: role ? [{ direction, run: { agentId: role, status, phase: 'model' } }] : [],
  } as unknown as AgentRunDetail
}
const task = (status: string, canvasResultState = 'waiting') =>
  ({
    status: 'approved',
    runId: run.id,
    canvasId: 'canvas',
    canvasResultState,
    kind: 'image',
    generationTaskId: 'accepted',
    generation: { status, id: 'accepted' },
  }) as AgentMediaRequest

describe('production updates', () => {
  it('gives the active member the floor and distinguishes a delivery from an assignment', () => {
    expect(meetingCue(detail('art_direction'), [], [], undefined, false)).toMatchObject({
      role: 'art_direction',
      now: '正在确定色调和材质',
    })
    expect(meetingCue(detail('cinematography'), [], [], undefined, false)).toMatchObject({
      role: 'cinematography',
      now: '正在安排机位和光线',
    })
    expect(
      meetingCue(detail('art_direction', 'succeeded', '暖黄点缀'), [], [], undefined, false).next,
    ).toContain('还需要摄影')
    expect(
      meetingCue(detail('art_direction', 'failed'), [], [], undefined, false).next,
    ).toBeUndefined()
    expect(
      meetingCue(detail('art_direction', 'succeeded'), [], [], undefined, false).now,
    ).not.toContain('交付')
    expect(meetingCue(detail('cinematography'), [], [], undefined, true).now).toContain('重连')
  })
  it('only shows a plan from this turn after dependencies complete, never from private reasoning', () => {
    const d = detail()
    d.steps = [
      { kind: 'model', reasoningText: 'should not be shown' } as AgentRunDetail['steps'][number],
    ]
    const todos = {
      items: [
        { id: 'old', createdRunId: 'another', status: 'pending', title: '过期', dependsOn: [] },
        {
          id: 'next',
          createdRunId: run.id,
          status: 'pending',
          title: '调整构图',
          dependsOn: ['old'],
        },
      ],
    } as unknown as AgentTodoList
    expect(meetingCue(d, [], [], todos, false).next).toBeUndefined()
    todos.items[0].status = 'completed'
    expect(meetingCue(d, [], [], todos, false).next).toContain('调整构图')
    d.run.stopRequested = true
    expect(meetingCue(d, [], [], todos, false).next).toBeUndefined()
  })
  it('distinguishes manual decisions, applied operations and save conflicts', () => {
    const op = {
      id: 'op',
      runId: 'current',
      status: 'pending',
      kind: 'edit',
      permissionMode: 'manual',
      batch: {
        nodes: {
          create: [],
          update: [{ changes: { position: { x: 200, y: 400 }, data: { text: '海边' } } }],
          delete: ['node'],
        },
        edges: { create: [], update: [], delete: ['edge'] },
      },
    } as unknown as AgentCanvasOperation
    expect(meetingCue(detail(), [], [op], undefined, false).now).toContain('等你确认')
    expect(canvasReceipt(op)).toBe('待确认')
    expect(canvasChanges(op).join(' ')).toContain('移到 (200, 400) · 文本 · 海边')
    expect(canvasChanges(op)).toContain('移除 1 条连线')
    expect(canvasReceipt({ ...op, status: 'conflict' })).toContain('未应用')
    const proposal = {
      ...task('queued'),
      status: 'pending',
      permissionMode: 'manual',
      canvasOperationId: 'op',
    } as AgentMediaRequest
    expect(
      meetingCue(detail(), [proposal], [{ ...op, status: 'applied' }], undefined, false).next,
    ).toContain('等你确认')
    expect(
      meetingCue(detail(), [{ ...proposal, runId: 'old' }], [], undefined, false).next,
    ).toBeUndefined()
    expect(shotCue([proposal], true, [op]).now).toContain('待保存')
    const conflict = { ...op, status: 'conflict' } as const
    expect(shotCue([proposal], true, [conflict])).toMatchObject({
      now: expect.stringContaining('保存冲突'),
      next: undefined,
    })
    expect(shotSummary(proposal, conflict)).toContain('保存冲突')
  })
  it('does not announce success while cancellation is being checked', () => {
    const r = task('succeeded', 'saved')
    r.generation!.mediaAction = {
      operation: 'cancel',
      status: 'checking',
    } as NonNullable<typeof r.generation>['mediaAction']
    expect(shotSummary(r)).toBe('取消核对中')
    expect(shotCue([r], true).next).toBeUndefined()
  })
  it('tracks all shots independently and requires the matching canvas receipt', () => {
    const result = shotCue(
      [task('processing'), task('queued'), task('succeeded'), task('succeeded', 'saved')],
      true,
    )
    expect(result.now).toContain('1 张生成中')
    expect(result.now).toContain('1 张排队中')
    expect(result.now).toContain('等待画布保存')
    expect(result.now).toContain('1/4')
    expect(
      shotCue(
        Array.from({ length: 9 }, () => task('succeeded', 'saved')),
        true,
      ),
    ).toMatchObject({ now: '已存到画布 9/9', next: undefined })
    expect(shotCue([task('uncertain'), task('succeeded', 'superseded')], true).next).toBeUndefined()
    expect(shotCue([task('processing')], false).next).toBeUndefined()
    expect(
      shotCue([{ ...task('succeeded', 'saved'), generationTaskId: 'other' }], true).now,
    ).toContain('需要核对')
    expect(shotCue([{ ...task('succeeded', 'saved'), status: 'rejected' }], true).now).toContain(
      '已拒绝',
    )
    expect(
      shotCue([{ ...task('queued'), status: 'pending', permissionMode: 'manual' }], true).now,
    ).toContain('待确认')
  })
})
