import type { AgentEvent, AgentRunDetail } from '@opengencanvas/client/types/agent'

export function applyAgentDelta(detail: AgentRunDetail | undefined, event: AgentEvent) {
  if (!detail || detail.run.id !== event.runId || event.sequence <= detail.run.eventCursor)
    return detail
  if (event.type !== 'message_delta' || !event.stepId || !event.payload.textDelta) return detail
  if (!detail.steps.some((step) => step.id === event.stepId && step.outcome === 'pending'))
    return detail
  return {
    ...detail,
    run: { ...detail.run, eventCursor: event.sequence },
    steps: detail.steps.map((step) =>
      step.id === event.stepId
        ? { ...step, previewText: (step.previewText ?? '') + event.payload.textDelta }
        : step,
    ),
  }
}

export function agentSnapshotIsOlder(previous: AgentRunDetail | undefined, next: AgentRunDetail) {
  return (
    !!previous &&
    previous.run.id === next.run.id &&
    (previous.run.eventCursor > next.run.eventCursor ||
      !!previous.delegations?.some((child) => {
        const incoming = next.delegations?.find((item) => item.id === child.id)
        return !incoming || child.run.eventCursor > incoming.run.eventCursor
      }))
  )
}
