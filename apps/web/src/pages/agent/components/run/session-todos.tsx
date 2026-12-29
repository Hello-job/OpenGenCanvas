import { AgentDisclosureTrigger } from '@/components/ui/beui/agent-disclosure'
import { useState } from 'react'
import { ListChecks } from 'lucide-react'
import { TaskRows } from '@/components/ui/beautiful-ui/task-rows'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ArtifactCard } from '@/pages/agent/components/conversation/artifact-card'
import { taskContinuation, todoStatus } from '@/pages/agent/utils/presentation'
import type { AgentTodoList } from '@opengencanvas/client/types/agent'

export function SessionTodos({
  list,
  userId,
  disabled,
  canContinue,
  onCompose,
  onRevise,
  paused = false,
  terminal = false,
  historical = false,
}: {
  list: AgentTodoList
  userId: string
  disabled: boolean
  canContinue: boolean
  onCompose: (text: string) => void
  onRevise: (id: string) => void
  paused?: boolean
  historical?: boolean
  terminal?: boolean
}) {
  const [open, setOpen] = useState<boolean>()
  const complete = list.items.every((item) =>
    ['completed', 'skipped', 'cancelled'].includes(item.status),
  )
  const expanded = open ?? (!historical && !complete)
  if (!list.items.length) return null
  return (
    <div
      role="group"
      className="beautiful-agent my-2 min-w-0 rounded-[var(--radius-content)] bg-accent p-1 ring-1 ring-inset ring-line light:bg-secondary"
      aria-label="任务进度"
    >
      <AgentDisclosureTrigger
        open={expanded}
        onClick={() => setOpen(!expanded)}
        className="min-h-10 w-full px-2"
      >
        <ListChecks className="size-3.5" />
        <span className="flex-1 font-medium">任务</span>
        <span className="tabular-nums">
          {list.items.filter((item) => ['completed', 'skipped'].includes(item.status)).length}/
          {list.items.length}
        </span>
      </AgentDisclosureTrigger>
      {expanded && (
        <TaskRows
          rows={list.items.map((selected) => ({
            key: selected.id,
            label: selected.title,
            status: ['completed', 'skipped'].includes(selected.status)
              ? 'done'
              : selected.status === 'failed'
                ? 'failed'
                : ['blocked', 'cancelled'].includes(selected.status)
                  ? 'paused'
                  : selected.status === 'in_progress'
                    ? terminal || paused
                      ? 'paused'
                      : 'running'
                    : 'pending',
            statusLabel:
              selected.status === 'in_progress' && (terminal || paused)
                ? '已暂停'
                : todoStatus[selected.status],
            detail: (
              <div className="min-w-0 space-y-1 text-sm leading-6">
                <p className="font-medium wrap-anywhere">{selected.title}</p>
                <p className="text-soft">
                  {todoStatus[selected.status]} · 已开始 {selected.attempt} 次
                </p>
                {selected.summary && (
                  <p className="wrap-anywhere whitespace-pre-wrap">{selected.summary}</p>
                )}
                {!!selected.dependsOn.length && (
                  <p className="text-soft">
                    依赖：
                    {selected.dependsOn
                      .map((id) => list.items.find((item) => item.id === id)?.title ?? id)
                      .join('、')}
                  </p>
                )}
                {selected.artifactId && (
                  <ArtifactCard
                    id={selected.artifactId}
                    userId={userId}
                    disabled={disabled}
                    onRevise={onRevise}
                  />
                )}
                {canContinue &&
                  ['pending', 'blocked', 'failed', 'cancelled'].includes(selected.status) && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-2"
                      disabled={disabled}
                      onClick={() => onCompose(taskContinuation(selected))}
                    >
                      准备继续此任务
                    </Button>
                  )}
              </div>
            ),
          }))}
        />
      )}
    </div>
  )
}
