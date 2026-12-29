import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { AgentDisclosureTrigger } from '@/components/ui/beui/agent-disclosure'
import { cn } from '@opengencanvas/ui/lib/utils'
// Adapted from Beautiful UI task-rows.tsx (MIT, Shane Levine, 2026).
// Source registry and controlled-state adaptations: docs/beautifului-agent-port.md.
import { useId, useState, type ReactNode } from 'react'
import { Check, Circle, CircleAlert } from 'lucide-react'
export type TaskRow = {
  key: string
  label: string
  status: 'done' | 'running' | 'pending' | 'failed' | 'paused'
  statusLabel: string
  detail: ReactNode
}
export function TaskRows({ rows, className }: { rows: TaskRow[]; className?: string }) {
  const listId = useId()
  const [openKey, setOpenKey] = useState<string | null>(null)
  return (
    <div className={cn('flex w-full min-w-0 flex-col gap-1', className)}>
      {rows.map((row) => {
        const open = openKey === row.key
        return (
          <div key={row.key} className="self-stretch overflow-hidden">
            <AgentDisclosureTrigger
              open={open}
              aria-controls={`${listId}-${row.key}`}
              onClick={() => {
                setOpenKey(open ? null : row.key)
              }}
              className="flex h-11 w-full items-center gap-2.5 px-2.5 text-left"
            >
              <span className="flex size-6 shrink-0 items-center justify-center">
                {row.status === 'running' ? (
                  <Spinner aria-hidden />
                ) : row.status === 'done' ? (
                  <Check className="size-3.5" />
                ) : row.status === 'failed' ? (
                  <CircleAlert className="size-3.5 text-error" />
                ) : (
                  <Circle className="size-3.5" />
                )}
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                {row.label}
              </span>
              <span
                className={cn(`shrink-0 text-sm ${row.status === 'failed' ? 'text-error' : ''}`)}
              >
                {row.statusLabel}
              </span>
            </AgentDisclosureTrigger>

            {/* dropdown detail — same expandable grammar as Chain of Thought */}
            <div
              id={`${listId}-${row.key}`}
              inert={!open}
              aria-hidden={!open}
              className="grid transition-[grid-template-rows,opacity] duration-300 motion-reduce:transition-none"
              style={{
                gridTemplateRows: open ? '1fr' : '0fr',
                opacity: open ? 1 : 0,
                transitionTimingFunction: 'cubic-bezier(0.23, 1, 0.32, 1)',
              }}
            >
              <div className="overflow-hidden">
                <div className="mb-2.5 grid grid-cols-[24px_1fr] gap-2.5 px-2.5">
                  <span aria-hidden className="mx-auto h-full w-px bg-line" />
                  <div className="flex flex-col gap-1.5">{row.detail}</div>
                </div>
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
