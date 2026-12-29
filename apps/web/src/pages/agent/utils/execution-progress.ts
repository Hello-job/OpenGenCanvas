import { isCanvasEdit, isMediaCreation } from '@/pages/agent/utils/tool-names'
import { agentFeed, type RunTimelineEntry } from '@/pages/agent/utils/feed'
import { agentRunActive, agentStatus, stepTitle } from '@/pages/agent/utils/presentation'
import {
  operationFailed,
  operationPending,
  mediaSummary,
} from '@/pages/agent/utils/operation-presentation'
import type {
  AgentRunDetail,
  AgentMediaRequest,
  AgentCanvasOperation,
} from '@opengencanvas/client/types/agent'

export type ExecutionState = 'completed' | 'running' | 'waiting' | 'attention' | 'cancelled'
export type ExecutionRow = {
  id: string
  title: string
  state: ExecutionState
  status: string
  item: RunTimelineEntry
}

function mediaState(request: AgentMediaRequest, operation?: AgentCanvasOperation): ExecutionState {
  if (['cancelled', 'rejected'].includes(request.status)) return 'cancelled'
  if (
    operationFailed({ step: { outcome: 'success' }, media: request, operation } as RunTimelineEntry)
  )
    return 'attention'
  if (request.status === 'pending' && request.permissionMode === 'manual') return 'waiting'
  if (request.generation?.status === 'succeeded')
    return !request.canvasId || request.canvasResultState === 'saved' ? 'completed' : 'waiting'
  return 'running'
}

function rowState(
  item: RunTimelineEntry,
  detail: AgentRunDetail,
): Pick<ExecutionRow, 'state' | 'status'> {
  const media = item.mediaBatch ?? (item.media ? [item.media] : [])
  if (media.length) {
    const states = media.map((request) => mediaState(request, item.operation))
    const completed = states.filter((state) => state === 'completed').length
    const state = states.includes('attention')
      ? 'attention'
      : states.includes('running')
        ? 'running'
        : states.includes('waiting')
          ? 'waiting'
          : states.includes('cancelled')
            ? 'cancelled'
            : 'completed'
    const waitingIndex = states.indexOf('waiting')
    const batchStatus =
      state === 'completed'
        ? `${completed}/${media.length} 已完成`
        : state === 'cancelled' && completed === 0
          ? `${media.length}/${media.length} 已取消`
          : `${completed}/${media.length} 已完成 · ${{ attention: '需要处理', running: '生成中', waiting: waitingIndex >= 0 ? mediaSummary(media[waitingIndex], item.operation) : '等待结果', cancelled: '部分已取消', completed: '已完成' }[state]}`
    return {
      state,
      status: media.length === 1 ? mediaSummary(media[0], item.operation) : batchStatus,
    }
  }
  if (item.question) {
    if (item.question.status === 'pending' && !agentRunActive(detail.run))
      return { state: 'attention', status: '回答状态待核对' }
    const state = {
      pending: 'waiting',
      answered: 'completed',
      cancelled: 'cancelled',
      expired: 'attention',
    } as const
    return {
      state: state[item.question.status],
      status: { pending: '等你回答', answered: '已回答', cancelled: '已取消', expired: '已过期' }[
        item.question.status
      ],
    }
  }
  if (operationFailed(item))
    return {
      state: 'attention',
      status: item.step.outcome === 'uncertain' ? '结果待核对' : '需要处理',
    }
  if (item.step.outcome === 'cancelled') return { state: 'cancelled', status: '已取消' }
  if (
    (isMediaCreation(item.step.name) ||
      isCanvasEdit(item.step.name) ||
      item.step.name === 'request_user_input') &&
    !item.operation
  )
    return { state: agentRunActive(detail.run) ? 'waiting' : 'attention', status: '结果待核对' }
  if (operationPending(item)) {
    if (!agentRunActive(detail.run)) return { state: 'attention', status: '未完成' }
    if (item.operation?.permissionMode === 'manual') return { state: 'waiting', status: '等待批准' }
    if (item.operation) return { state: 'waiting', status: '等待画布保存' }
    return { state: 'running', status: '进行中' }
  }
  return { state: 'completed', status: '已完成' }
}

/** Display only committed facts. A successful carrier call is not a completed generation/save. */
export function executionProgress(
  detail: AgentRunDetail,
  media: AgentMediaRequest[],
  operations: AgentCanvasOperation[],
) {
  const records = agentFeed(detail, media, operations).flatMap((segment) =>
    segment.kind === 'operations'
      ? segment.items
      : segment.kind === 'message' && segment.item.step.kind === 'tool'
        ? [segment.item]
        : [],
  )
  // These successful receipts are deliberately absent from the conversational output.
  for (const step of detail.steps) {
    if (
      step.kind === 'tool' &&
      step.outcome === 'success' &&
      !step.result?.isError &&
      ['get_todo_list', 'update_todo_list', 'wait_for_media'].includes(step.name)
    )
      records.push({ id: `${detail.run.id}:${step.id}`, step, role: 'tool', text: '' })
  }
  const rows: ExecutionRow[] = records
    .sort((a, b) => a.step.id - b.step.id)
    .map((item) => ({
      id: item.id,
      title: item.question
        ? '询问要求'
        : item.media?.kind === 'video'
          ? '视频生成'
          : item.skillReadSteps
            ? '读取技能资料'
            : stepTitle(item.step),
      ...rowState(item, detail),
      item,
    }))
  const completed = rows.filter((row) => row.state === 'completed').length
  const current = rows
    .filter((row) => row.state === 'running' || row.state === 'waiting')
    .sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running'))
  const attention = rows.some((row) => row.state === 'attention')
  const active = agentRunActive(detail.run)
  const modelActive =
    detail.run.status === 'running' &&
    ['model', 'thinking', 'responding'].includes(detail.run.phase)
  const headline =
    detail.run.stopRequested && active
      ? '停止中'
      : modelActive
        ? agentStatus(detail.run)
        : current.length
          ? `${current[0].state === 'waiting' ? current[0].status : '当前'} · ${current[0].title}${current.length > 1 ? ` 等 ${current.length} 项` : ''}`
          : detail.run.status === 'succeeded' && attention
            ? '执行结束 · 有未解决步骤'
            : agentStatus(detail.run)
  return { rows, completed, headline, attention, active }
}
