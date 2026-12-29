import { RunIssueCard } from '../conversation/run-issue-card'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { agentMessages } from '@/i18n/messages/agent'

export function ContextLimitCard({
  disabled,
  onReload,
  onContinue,
}: {
  disabled: boolean
  onReload: () => void
  onContinue: () => void
}) {
  const messages = agentMessages.contextLimit
  return (
    <RunIssueCard
      slot="context-limit-card"
      title={messages.title}
      description={messages.description}
      actions={
        <>
          <Button size="sm" variant="ghost" onClick={onReload}>
            {agentMessages.runRecovery.reload}
          </Button>
          <Button size="sm" variant="primary" disabled={disabled} onClick={onContinue}>
            {messages.continue}
          </Button>
        </>
      }
    />
  )
}
