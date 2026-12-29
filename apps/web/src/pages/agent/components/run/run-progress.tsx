import { useId, useState } from 'react'
import { Check, CircleAlert, Clock3, LoaderCircle, Minus } from 'lucide-react'
import { AgentDisclosure, AgentDisclosureTrigger } from '@/components/ui/beui/agent-disclosure'
import { AgentOperationDetails } from '@/pages/agent/components/run/agent-operation-feed'
import { RecoveredToolHistory } from '@/pages/agent/components/run/recovered-tool-history'
import { executionProgress, type ExecutionRow } from '@/pages/agent/utils/execution-progress'
import { recoveredToolSteps } from '@/pages/agent/utils/tool-recovery'
import { cn } from '@opengencanvas/ui/lib/utils'
import type {
  AgentRunDetail,
  AgentMediaRequest,
  AgentCanvasOperation,
} from '@opengencanvas/client/types/agent'

function ProgressRow({ row, stale }: { row: ExecutionRow; stale: boolean }) {
  const id = useId()
  const [open, setOpen] = useState(false)
  const Icon = {
    completed: Check,
    running: LoaderCircle,
    waiting: Clock3,
    attention: CircleAlert,
    cancelled: Minus,
  }[row.state]
  return (
    <li className="min-w-0" data-slot="tool-row" data-state={row.state}>
      <AgentDisclosureTrigger
        open={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="w-full items-start px-0"
      >
        <Icon
          aria-hidden="true"
          className={cn(
            'mt-0.5 size-3.5 shrink-0',
            row.state === 'running' && !stale && 'animate-spin motion-reduce:animate-none',
            row.state === 'attention' && 'text-warning',
          )}
        />
        <span
          className={cn(
            'min-w-0 flex-1 text-left wrap-anywhere',
            row.state === 'running' && 'font-medium text-foreground',
          )}
        >
          {row.title}
        </span>
        <span
          className={cn(
            'max-w-[55%] text-right wrap-anywhere',
            row.state === 'attention' && 'text-warning',
          )}
        >
          {row.status}
        </span>
      </AgentDisclosureTrigger>
      <AgentDisclosure id={id} open={open}>
        {open && (
          <div className="pb-2 pl-5">
            <AgentOperationDetails item={row.item} />
          </div>
        )}
      </AgentDisclosure>
    </li>
  )
}

export function RunProgress({
  detail,
  media,
  operations,
  stale,
}: {
  detail: AgentRunDetail
  media: AgentMediaRequest[]
  operations: AgentCanvasOperation[]
  stale: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const id = useId()
  const progress = executionProgress(detail, media, operations)
  const recovered = recoveredToolSteps(detail)
  const completed = progress.rows.filter((row) => row.state === 'completed')
  const earlier = new Set(completed.slice(0, -4).map((row) => row.id))
  const visible = expanded ? progress.rows : progress.rows.filter((row) => !earlier.has(row.id))
  return (
    <section className="my-3 min-w-0 text-sm" aria-label="执行进度" data-slot="run-progress">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span role="status" className={cn('font-medium', progress.attention && 'text-warning')}>
          {stale ? '状态待更新' : progress.headline}
        </span>
        {progress.rows.length > 0 && (
          <span className="text-soft">已完成 {progress.completed} 项</span>
        )}
      </div>
      {earlier.size > 0 && (
        <AgentDisclosureTrigger
          open={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
          className="px-0"
        >
          {expanded ? '收起较早步骤' : `查看较早 ${earlier.size} 项`}
        </AgentDisclosureTrigger>
      )}
      <ol id={id} aria-label="执行步骤" className="space-y-0.5 border-l border-line pl-3">
        {visible.map((row) => (
          <ProgressRow key={row.id} row={row} stale={stale} />
        ))}
      </ol>
      <RecoveredToolHistory steps={recovered} />
    </section>
  )
}
