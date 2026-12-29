import { rejectedRequest } from '@/pages/agent/utils/recovery'
import { agentMessages } from '@/i18n/messages/agent'
import { CreditShortfallCard } from '../conversation/credit-shortfall-card'
import { RunIssueCard } from '../conversation/run-issue-card'
import { AgentRunStatus } from '@/pages/agent/components/conversation/agent-run-status'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { agentErrorMessage } from '@/pages/agent/utils/presentation'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'

export function RunExecution({
  detail,
  onReload,
  onContinue,
  onResend,
  disabled,
  activityInFeed = false,
  statusInFeed = false,
  uncertainResult = false,
}: {
  detail: AgentRunDetail
  onReload: () => void
  onContinue: () => void
  onResend?: () => void
  disabled: boolean
  activityInFeed?: boolean
  statusInFeed?: boolean
  uncertainResult?: boolean
}) {
  const { run } = detail
  const messages = agentMessages.runRecovery
  const checkResult = uncertainResult || run.recoveryAction === 'check_result'
  const rejected = !checkResult && rejectedRequest(detail)
  if (rejected) {
    const original = rejected.kind === 'original'
    return (
      <RunIssueCard
        title={agentMessages.runStatus.failed}
        description={original ? messages.rejected : messages.previousInstruction(rejected.turn)}
        actions={
          original &&
          onResend && (
            <Button size="sm" variant="primary" disabled={disabled} onClick={onResend}>
              {messages.resend}
            </Button>
          )
        }
      />
    )
  }
  const memoryFailed = ['failed', 'uncertain'].includes(run.memoryWrite?.status ?? '')
  if (run.status === 'succeeded' && memoryFailed)
    return (
      <RunIssueCard
        role="status"
        title={
          run.memoryWrite?.status === 'uncertain'
            ? messages.memoryUnconfirmed
            : messages.memoryFailed
        }
      />
    )
  if (run.status === 'succeeded' && !run.errorCode && !checkResult && run.recoveryAction === 'none')
    return null
  const actions = (run.recoveryAction !== 'none' || checkResult) && (
    <>
      <Button size="sm" variant="ghost" onClick={onReload}>
        {messages.reload}
      </Button>
      {run.recoveryAction === 'new_run' && !checkResult && (
        <Button size="sm" variant="primary" disabled={disabled} onClick={onContinue}>
          {messages.continue}
        </Button>
      )}
    </>
  )
  if (!checkResult && run.status === 'failed' && run.errorCode === 'credit_insufficient') {
    return <CreditShortfallCard>{actions}</CreditShortfallCard>
  }
  return (
    <AgentRunStatus
      run={run}
      activityInFeed={activityInFeed}
      statusInFeed={statusInFeed}
      error={
        checkResult
          ? uncertainResult
            ? messages.mediaUnconfirmed
            : messages.replyUnconfirmed
          : run.errorCode
            ? agentErrorMessage(run.errorCode)
            : undefined
      }
      actions={actions}
    />
  )
}
