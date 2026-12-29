import { timelineToolName } from '@/pages/agent/utils/tool-names'
import type { AgentRun, AgentRunDetail, AgentTodo } from '@opengencanvas/client/types/agent'
import { agentMessages } from '@/i18n/messages/agent'

export function agentSessionTitle(title: string) {
  const text = title
    .replace(/\[(?:image|file) \d+\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (text) return text
  if (/\[image \d+\]/.test(title)) return agentMessages.sessionTitle.image
  if (/\[file \d+\]/.test(title)) return agentMessages.sessionTitle.file
  return ''
}

export const agentRunActive = (run: AgentRun) =>
  ['queued', 'running', 'waiting_input', 'waiting_approval', 'waiting_external'].includes(
    run.status,
  )

export const agentRunNeedsAttention = (run: AgentRun) =>
  ['failed', 'blocked', 'interrupted', 'uncertain'].includes(run.status)

export function agentStatus(run: AgentRun) {
  if (agentRunActive(run) && run.stopRequested) return agentMessages.runPhase.stopping

  if (run.status === 'running') return agentMessages.runPhase[run.phase]
  if (run.status === 'waiting_external') {
    return run.waitingReason === 'delegation'
      ? agentMessages.externalWait.delegation
      : run.waitingReason === 'canvas'
        ? agentMessages.externalWait.canvas
        : agentMessages.externalWait.media
  }
  return agentMessages.runStatus[run.status]
}

export function publicText(content: AgentRunDetail['messages'][number]['content']) {
  if (typeof content.text === 'string') return content.text
  const blocks = content.content
  if (!Array.isArray(blocks)) return ''
  return blocks
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text as string)
    .join('\n')
}

export function savedArtifacts(detail: AgentRunDetail) {
  const ids = new Set<string>()
  for (const step of detail.steps) {
    if (step.kind !== 'tool' || step.status !== 'completed' || step.result?.isError) continue
    const result = step.result?.details
    if (
      result &&
      typeof result === 'object' &&
      'saved' in result &&
      result.saved === true &&
      'artifactId' in result &&
      typeof result.artifactId === 'string'
    )
      ids.add(result.artifactId)
  }
  return [...ids]
}

export const todoStatus = agentMessages.todoStatus

export function stepTitle(step: AgentRunDetail['steps'][number]) {
  if (step.kind === 'model') return agentMessages.runStep.model
  return agentMessages.toolTitle[timelineToolName(step.name)] ?? step.name
}

export function stepStatus(step: Pick<AgentRunDetail['steps'][number], 'outcome' | 'result'>) {
  // A completed tool may have returned an error; status alone is not success.
  if (step.result?.isError === true) return 'error' as const
  return step.outcome === 'pending' ? ('running' as const) : step.outcome
}

export function taskContinuation(task: AgentTodo) {
  return `请先读取当前会话任务清单，核对任务「${task.title}」（${task.id}）的状态、依赖和已保存结果，再继续该任务；不要重复已完成的操作。`
}

export function agentErrorMessage(code: string) {
  return agentMessages.runError[code] ?? agentMessages.runStep.errorFallback
}
