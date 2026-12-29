import { TaskRows } from '@/components/ui/beautiful-ui/task-rows'
import { useId, useState } from 'react'
import { canvasMessages } from '@/i18n/messages/canvas'
import { Camera, Palette, Clapperboard, Code2, Users } from 'lucide-react'
import { AgentDisclosure, AgentDisclosureTrigger } from '@/components/ui/beui/agent-disclosure'
import { ButtonLink } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ToolChips } from '@/components/ui/beautiful-ui/tool-chips'
import { QuestionCard } from '@/pages/agent/components/interaction/question-card'
import {
  agentRunActive,
  agentStatus,
  agentErrorMessage,
  stepTitle,
  todoStatus,
} from '@/pages/agent/utils/presentation'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'

type Delegation = NonNullable<AgentRunDetail['delegations']>[number]

const rolePresentation = new Map([
  ['art_direction', { label: canvasMessages.crew.names.art_direction, Icon: Palette }],
  ['cinematography', { label: canvasMessages.crew.names.cinematography, Icon: Camera }],
  ['code', { label: '编程子任务', Icon: Code2 }],
  ['character_design', { label: '人物设定子任务', Icon: Users }],
  ['storyboard', { label: '分镜子任务', Icon: Clapperboard }],
])

export function AgentDelegationCard({
  delegation,
  userId,
  stale,
}: {
  delegation: Delegation
  userId: string
  stale: boolean
}) {
  const bodyId = useId()
  const [expanded, setExpanded] = useState(false)
  const { run, steps, interactions, publications } = delegation
  const { label, Icon } = rolePresentation.get(run.agentId) ?? { label: '子任务', Icon: Code2 }
  const direction = run.status === 'succeeded' ? delegation.direction : undefined
  const pending = interactions.filter((item) => item.status === 'pending')
  const failed = ['failed', 'uncertain', 'interrupted', 'blocked'].includes(run.status)
  return (
    <section className="min-w-0 py-1 text-sm" aria-label={`${label}：${delegation.title}`}>
      <AgentDisclosureTrigger
        open={expanded}
        aria-controls={bodyId}
        onClick={() => setExpanded(!expanded)}
      >
        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
        <span className={direction ? 'shrink-0' : 'min-w-0 truncate'}>{delegation.title}</span>
        <span className={failed ? 'text-error' : 'shrink-0 text-soft'}>
          {direction ? canvasMessages.crew.activity.delivered : agentStatus(run)}
        </span>
        {direction && !expanded && (
          <span className="min-w-0 truncate text-foreground">{direction}</span>
        )}
      </AgentDisclosureTrigger>
      {failed && (
        <p role="status" className="py-1 text-error">
          {agentErrorMessage(run.errorCode)}
        </p>
      )}
      {pending.map((item) => (
        <QuestionCard key={item.id} interaction={item} userId={userId} stale={stale} />
      ))}
      <AgentDisclosure id={bodyId} open={expanded}>
        {expanded && (
          <div className="space-y-1 pl-5">
            {direction && <p className="wrap-anywhere whitespace-pre-wrap">{direction}</p>}
            {!!delegation.todos?.items.length && (
              <TaskRows
                rows={delegation.todos.items.map((todo) => ({
                  key: todo.id,
                  label: todo.title,
                  statusLabel: todoStatus[todo.status],
                  status: ['completed', 'skipped'].includes(todo.status)
                    ? 'done'
                    : todo.status === 'failed'
                      ? 'failed'
                      : ['blocked', 'cancelled'].includes(todo.status)
                        ? 'paused'
                        : todo.status === 'in_progress'
                          ? 'running'
                          : 'pending',
                  detail: todo.summary,
                }))}
              />
            )}

            {steps.map((step) =>
              step.kind === 'model' ? (
                step.previewText && (
                  <p key={step.id} className="whitespace-pre-wrap text-soft">
                    {step.previewText}
                  </p>
                )
              ) : (
                <ToolChips
                  key={step.id}
                  steps={[
                    {
                      id: String(step.id),
                      icon: 'run',
                      label: stepTitle(step),
                      chip: '',
                      pending: agentRunActive(run) && step.outcome === 'pending',
                      failed:
                        !!step.result?.isError ||
                        ['error', 'uncertain', 'interrupted'].includes(step.outcome),
                      detail: step.errorCode ? [{ text: agentErrorMessage(step.errorCode) }] : [],
                    },
                  ]}
                />
              ),
            )}
            {interactions
              .filter((item) => item.status !== 'pending')
              .map((item) => (
                <QuestionCard key={item.id} interaction={item} userId={userId} stale={stale} />
              ))}
          </div>
        )}
      </AgentDisclosure>
      {publications
        .flatMap((publication) => publication.files)
        .map((file) => (
          <ButtonLink
            key={file.id}
            href={file.url}
            variant="ghost"
            size="sm"
            className="max-w-full justify-start"
          >
            <span className="truncate">{file.path}</span>
          </ButtonLink>
        ))}
    </section>
  )
}
