import { CircleCheck, CircleMinus } from 'lucide-react'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { agentMessages } from '@/i18n/messages/agent'
import type { AgentStep } from '@opengencanvas/client/types/agent'

export function ContextCompactionStatus({
  step,
  cancelled,
}: {
  step: AgentStep
  cancelled: boolean
}) {
  const pending = step.outcome === 'pending' && !cancelled
  const completed = step.outcome === 'success'
  const Icon = pending ? Spinner : completed ? CircleCheck : CircleMinus
  const messages = agentMessages.contextCompaction
  const label = pending
    ? messages.pending
    : completed
      ? messages.completed
      : cancelled
        ? messages.stopped
        : messages.failed

  return (
    <div
      data-slot="context-compaction"
      role="status"
      className="flex items-center gap-2 py-1 text-sm text-muted-foreground"
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      {label}
    </div>
  )
}
