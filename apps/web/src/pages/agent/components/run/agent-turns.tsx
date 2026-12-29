import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { agentMessages } from '@/i18n/messages/agent'
import type { useAgentWorkspace } from '@/pages/agent/hooks/use-agent-workspace'
import type {
  AgentCanvasOperation,
  AgentMediaRequest,
  AgentRunDetail,
  AgentTodoList,
} from '@opengencanvas/client/types/agent'
import { RunContent } from './run-content'
import { SessionTodos } from './session-todos'

type AgentTurnsProps = Pick<ReturnType<typeof useAgentWorkspace>, 'details' | 'runs'> & {
  userId: string
  pinnedQuestionId?: string
  pinnedMediaStepId?: number
  disabled: boolean
  canResume: boolean
  stale: boolean
  media: AgentMediaRequest[]
  operations: AgentCanvasOperation[]
  todosByRun: ReadonlyMap<string, AgentTodoList>
  onRevise: (id: string) => void
  onCompose: (text: string) => void
  onReload: () => void
  onContinue: (detail: AgentRunDetail) => void
  onResend: (detail: AgentRunDetail) => void
  resultNeedsCheck: boolean
}

export function AgentTurns({
  details,
  runs,
  userId,
  pinnedQuestionId,
  pinnedMediaStepId,
  disabled,
  canResume,
  stale,
  media,
  operations,
  todosByRun,
  onRevise,
  onCompose,
  onReload,
  onContinue,
  onResend,
  resultNeedsCheck,
}: AgentTurnsProps) {
  return details.map((detail, index) => {
    const run = runs[index]
    const data = detail.data
    const todos = todosByRun.get(run.id)
    return (
      <div key={run.id}>
        {data && (
          <RunContent
            detail={data}
            pinnedQuestionId={pinnedQuestionId}
            pinnedMediaStepId={pinnedMediaStepId}
            userId={userId}
            disabled={disabled || detail.isError || resultNeedsCheck}
            onRevise={onRevise}
            onCompose={onCompose}
            media={media.filter((item) => item.runId === data.run.id)}
            operations={operations.filter((item) => item.runId === data.run.id)}
            stale={detail.isError || stale}
            onReload={onReload}
            onContinue={() => onContinue(data)}
            onResend={canResume ? () => onResend(data) : undefined}
          />
        )}
        {todos && (
          <SessionTodos
            list={todos}
            userId={userId}
            disabled={disabled}
            canContinue={canResume}
            historical
            terminal
            onCompose={onCompose}
            onRevise={onRevise}
          />
        )}
        {detail.isPending && (
          <p role="status" className="py-4 text-soft">
            {agentMessages.workspace.loadingTurn(run.turn)}
          </p>
        )}
        {detail.isError && (
          <FormError>
            {agentMessages.workspace.loadTurnFailed}{' '}
            <Button variant="ghost" size="sm" onClick={() => void detail.refetch()}>
              {agentMessages.workspace.retry}
            </Button>
          </FormError>
        )}
      </div>
    )
  })
}
