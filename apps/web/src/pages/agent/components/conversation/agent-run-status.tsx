import { RunIssueCard } from './run-issue-card'
import type { ReactNode } from 'react'
import { LoadingState } from '@/components/ui/beautiful-ui/loading-state'
import {
  agentRunActive,
  agentRunNeedsAttention,
  agentStatus,
} from '@/pages/agent/utils/presentation'
import type { AgentRun } from '@opengencanvas/client/types/agent'

export function AgentRunStatus({
  run,
  activityInFeed = false,
  statusInFeed = false,
  error,
  actions,
}: {
  run: AgentRun
  activityInFeed?: boolean
  statusInFeed?: boolean
  error?: string
  actions?: ReactNode
}) {
  const active = agentRunActive(run)
  const loading =
    active && !activityInFeed && !['waiting_input', 'waiting_approval'].includes(run.status)
  const terminal = !active && run.status !== 'succeeded'
  const showStatus = !statusInFeed && (loading || terminal)
  if (error || agentRunNeedsAttention(run)) {
    return <RunIssueCard title={agentStatus(run)} description={error} actions={actions} />
  }
  if (!showStatus && !actions) return null
  return (
    <div className="mt-2 text-sm" data-slot="agent-run-status">
      {showStatus && (
        <div className="flex min-h-8 flex-wrap items-center gap-x-2">
          {loading ? (
            <LoadingState label={agentStatus(run)} startedAt={run.startedAt ?? run.createdAt} />
          ) : (
            <span role="status" className="flex min-h-8 items-center text-soft">
              {agentStatus(run)}
            </span>
          )}
        </div>
      )}
      {actions && <div className="mt-2 flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}
