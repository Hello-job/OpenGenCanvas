import { describe, expect, it } from 'vitest'
import { pendingMediaApproval, splitSessionTodos } from '@/pages/agent/utils/interaction-dock'
import type {
  AgentCanvasOperation,
  AgentMediaRequest,
  AgentRun,
  AgentTodoList,
} from '@opengencanvas/client/types/agent'
const run = { id: 'current', status: 'waiting_approval' } as AgentRun
const requests = Array.from({ length: 4 }, (_, i) => ({
  id: `r-${i}`,
  runId: run.id,
  stepId: 42,
  status: 'pending',
  permissionMode: 'manual',
})) as AgentMediaRequest[]
describe('composer interaction ownership', () => {
  it('pins the entire current decision and excludes old or automatic requests', () => {
    const old = { ...requests[0], runId: 'old', stepId: 2 }
    expect(pendingMediaApproval([old, ...requests], run)).toEqual(requests)
    expect(
      pendingMediaApproval(
        requests.map((r) => ({ ...r, permissionMode: 'automatic' })),
        run,
      ),
    ).toEqual([])
    expect(pendingMediaApproval(requests, { ...run, status: 'succeeded' })).toEqual([])
    expect(pendingMediaApproval(requests, { ...run, stopRequested: true })).toEqual([])
    expect(pendingMediaApproval(requests, { ...run, id: 'other' })).toEqual([])
  })
  it('never silently approves a partial batch or a conflicted preparation', () => {
    expect(
      pendingMediaApproval([{ ...requests[0], status: 'approved' }, ...requests.slice(1)], run),
    ).toEqual([])
    expect(
      pendingMediaApproval(requests, run, [
        { stepId: 42, status: 'conflict' } as AgentCanvasOperation,
      ]),
    ).toEqual([])
  })
  it('archives whole finished turns and retains every item of an unfinished turn', () => {
    const list = {
      sessionId: 'session',
      items: [
        { id: 'a', createdRunId: 'old', updatedRunId: 'new', status: 'completed' },
        { id: 'b', createdRunId: 'old', status: 'skipped' },
        { id: 'c', createdRunId: 'new', status: 'in_progress' },
        { id: 'd', createdRunId: 'new', status: 'cancelled' },
      ],
    } as AgentTodoList
    const result = splitSessionTodos(list, { ...run, id: 'new' })
    expect(result.current?.items.map((t) => t.id)).toEqual(['c', 'd'])
    expect(result.history.get('old')?.items.map((t) => t.id)).toEqual(['a', 'b'])
    expect(result.history.has('new')).toBe(false)
    expect(list.items).toHaveLength(4)
    expect(splitSessionTodos({ ...list, items: list.items.slice(0, 2) }).current).toBeUndefined()
    expect(splitSessionTodos().history.size).toBe(0)
  })
  it('keeps 1/2 together and moves the complete 2/2 checklist into history exactly once', () => {
    const list = {
      sessionId: 'session',
      items: [
        { id: 'draft', createdRunId: 'turn', status: 'completed' },
        { id: 'images', createdRunId: 'turn', status: 'in_progress' },
      ],
    } as AgentTodoList
    for (const status of ['pending', 'in_progress', 'blocked', 'failed'] as const) {
      const result = splitSessionTodos(
        { ...list, items: [list.items[0], { ...list.items[1], status }] },
        { ...run, id: 'turn' },
      )
      expect(result.current?.items).toHaveLength(2)
      expect(result.current?.items.filter((item) => item.status === 'completed')).toHaveLength(1)
      expect(result.history.size).toBe(0)
    }
    const finished = splitSessionTodos({
      ...list,
      items: list.items.map((item) => ({
        ...item,
        status: 'completed',
        updatedRunId: 'later-turn',
      })),
    })
    expect(finished.current).toBeUndefined()
    expect([...finished.history.keys()]).toEqual(['turn'])
    expect(finished.history.get('turn')?.items).toHaveLength(2)
    // Projection does not rewrite the server's task states.
    expect(list.items[1].status).toBe('in_progress')
  })
  it('archives stopped and unfinished plans and only pins them again on explicit use', () => {
    const list = {
      items: [
        { id: 'a', createdRunId: 'old', updatedRunId: 'old', status: 'blocked' },
        { id: 'b', createdRunId: 'old', updatedRunId: 'old', status: 'pending' },
      ],
    } as AgentTodoList
    for (const active of [
      undefined,
      { ...run, id: 'old', status: 'succeeded' } as AgentRun,
      { ...run, id: 'old', stopRequested: true },
      run,
    ]) {
      const result = splitSessionTodos(list, active)
      expect(result.current).toBeUndefined()
      expect(result.history.get('old')?.items).toHaveLength(2)
    }
    const resumed = {
      ...list,
      items: [
        {
          ...list.items[0],
          status: 'in_progress' as const,
          activeRunId: run.id,
          updatedRunId: run.id,
        },
        list.items[1],
      ],
    }
    expect(splitSessionTodos(resumed, run).current?.items).toHaveLength(2)
    expect(splitSessionTodos(resumed, run).history.size).toBe(0)
    expect(splitSessionTodos(resumed).history.get('old')?.items).toHaveLength(2)
  })
})
