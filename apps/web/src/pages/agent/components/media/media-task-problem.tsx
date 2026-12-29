import { agentMessages } from '@/i18n/messages/agent'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { taskErrorMessage } from '@/pages/canvas/editor/image/generation'
import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'

export function MediaTaskProblem({
  task,
  label,
  onReload,
}: {
  task: AgentMediaRequest['generation']
  label?: string
  onReload?: () => void
}) {
  if (task?.status !== 'failed' && task?.status !== 'uncertain') return null
  const uncertain = task.status === 'uncertain'
  return (
    <div className="mt-2" data-slot="media-task-problem">
      <Alert>
        {label && `${label} · `}
        {uncertain ? agentMessages.mediaTask.resultPending : agentMessages.mediaTask.failed} ·{' '}
        {taskErrorMessage(task) || agentMessages.mediaTask.noReason}
        {uncertain && agentMessages.mediaTask.verifyOriginal}
      </Alert>
      {uncertain && onReload && (
        <Button variant="ghost" size="sm" onClick={onReload}>
          {agentMessages.mediaTask.reload}
        </Button>
      )}
    </div>
  )
}
