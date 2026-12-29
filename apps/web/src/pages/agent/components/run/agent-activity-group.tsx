import { useId, useState, type ReactNode } from 'react'
import { FileText } from 'lucide-react'
import { AgentDisclosure, AgentDisclosureTrigger } from '@/components/ui/beui/agent-disclosure'
import {
  operationCategory,
  operationFailed,
  operationPending,
} from '@/pages/agent/utils/operation-presentation'
import type { RunTimelineEntry } from '@/pages/agent/utils/feed'

export function AgentActivityGroup({
  items,
  children,
}: {
  items: RunTimelineEntry[]
  children: ReactNode
}) {
  const id = useId()
  const [manual, setManual] = useState<boolean | null>(null)
  if (items.length < 2) return children
  const failed = items.some(operationFailed)
  const pending = items.some(operationPending)
  const open = manual ?? (failed || pending)
  const category = operationCategory(items[0]!)
  const same = items.every((item) => operationCategory(item) === category)
  const reading = same && category === 'read'
  const label = reading
    ? '读取资料'
    : same && (category === 'edit' || category === 'create')
      ? '更新内容'
      : '执行操作'
  return (
    <div className="min-w-0">
      <AgentDisclosureTrigger
        open={open}
        revealChevronOnHover
        aria-controls={id}
        onClick={() => setManual(!open)}
        className={reading ? '-mx-1.5' : undefined}
      >
        {reading && <FileText className="size-3.5 shrink-0" aria-hidden="true" />}
        <span>{label}</span>
        <span className={failed ? 'text-error' : 'text-soft'}>
          {failed ? '执行失败' : pending ? '进行中' : items.length}
        </span>
      </AgentDisclosureTrigger>
      <AgentDisclosure id={id} open={open}>
        {open && <div className="pl-5">{children}</div>}
      </AgentDisclosure>
    </div>
  )
}
