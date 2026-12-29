import type {
  AgentCanvasOperation,
  AgentMediaRequest,
  AgentRun,
  AgentTodoList,
} from '@opengencanvas/client/types/agent'
import { agentRunActive } from '@/pages/agent/utils/presentation'

/** Pin one whole manual decision; never reduce a batch to only its pending members. */
export function pendingMediaApproval(
  requests: AgentMediaRequest[],
  run?: AgentRun,
  operations: AgentCanvasOperation[] = [],
) {
  if (
    !run ||
    run.stopRequested ||
    !['running', 'waiting_approval', 'waiting_external'].includes(run.status)
  )
    return []
  const first = requests.find(
    (r) =>
      r.runId === run.id &&
      r.permissionMode === 'manual' &&
      r.status === 'pending' &&
      !operations.some(
        (op) => op.stepId === r.stepId && ['conflict', 'rejected', 'cancelled'].includes(op.status),
      ),
  )
  if (!first) return []
  const group = requests.filter((r) => r.runId === run.id && r.stepId === first.stepId)
  return group.every((r) => r.status === 'pending' && r.permissionMode === 'manual') ? group : []
}

/** Only the active run's unfinished plans belong in the dock; keep each plan at its origin in history. */
export function splitSessionTodos(list?: AgentTodoList, run?: AgentRun) {
  const history = new Map<string, AgentTodoList>()
  if (!list) return { current: undefined, history }
  const activeTurns = new Set(
    run && agentRunActive(run) && !run.stopRequested
      ? list.items
          .filter(
            (item) =>
              item.createdRunId === run.id ||
              item.updatedRunId === run.id ||
              item.activeRunId === run.id,
          )
          .map((item) => item.createdRunId)
      : [],
  )
  const unfinishedTurns = new Set(
    list.items
      .filter(
        (item) =>
          activeTurns.has(item.createdRunId) &&
          !['completed', 'skipped', 'cancelled'].includes(item.status),
      )
      .map((item) => item.createdRunId),
  )
  const current = {
    ...list,
    items: list.items.filter((item) => unfinishedTurns.has(item.createdRunId)),
  }
  for (const item of list.items) {
    if (unfinishedTurns.has(item.createdRunId)) continue
    const group = history.get(item.createdRunId) ?? { ...list, items: [] }
    group.items.push(item)
    history.set(item.createdRunId, group)
  }
  return { current: current.items.length ? current : undefined, history }
}
