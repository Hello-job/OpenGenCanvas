// Adapted from beui.dev/r/tool-result.json (MIT). See docs/ui-components.md.
import { ChevronDown, CircleCheck, CircleX, CircleHelp, LoaderCircle, Ban } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { useId, useState, type ReactNode } from 'react'
import { AgentDisclosure } from '@/components/ui/beui/agent-disclosure'
import { SPRING_SWAP } from '@opengencanvas/ui/lib/beui/ease'
import { cn } from '@opengencanvas/ui/lib/utils'

export type ToolResultStatus =
  | 'running'
  | 'success'
  | 'error'
  | 'cancelled'
  | 'uncertain'
  | 'interrupted'
  | 'waiting'
const labels = {
  running: '进行中',
  success: '已完成',
  error: '失败',
  cancelled: '已取消',
  uncertain: '结果未知',
  interrupted: '已中断',
  waiting: '等待中',
}
const icons = {
  running: LoaderCircle,
  success: CircleCheck,
  error: CircleX,
  cancelled: Ban,
  uncertain: CircleHelp,
  interrupted: CircleHelp,
  waiting: CircleHelp,
}

export function ToolResult({
  title,
  status,
  children,
  defaultOpen = false,
}: {
  title: ReactNode
  status: ToolResultStatus
  children: ReactNode
  defaultOpen?: boolean
}) {
  const reduce = useReducedMotion() ?? false
  const baseId = useId()
  const [open, setOpen] = useState(defaultOpen)
  const Icon = icons[status]
  return (
    <div data-state={status} className="w-full text-sm">
      <button
        type="button"
        id={`${baseId}-trigger`}
        aria-expanded={open}
        aria-controls={`${baseId}-content`}
        onClick={() => setOpen(!open)}
        className="group flex min-h-8 w-full items-center gap-2 rounded-[var(--radius-control)] py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-soft"
      >
        <Icon
          aria-hidden="true"
          className={cn(
            'size-3.5 shrink-0 text-soft',
            status === 'running' && !reduce && 'animate-spin',
            ['error', 'uncertain'].includes(status) && 'text-warning',
          )}
        />
        <span className="min-w-0 flex-1 wrap-anywhere">{title}</span>
        <span className="shrink-0 text-soft">{labels[status]}</span>
        <motion.span
          aria-hidden="true"
          animate={{ rotate: open ? 180 : 0 }}
          transition={reduce ? { duration: 0 } : SPRING_SWAP}
        >
          <ChevronDown className="size-3.5 text-soft" />
        </motion.span>
      </button>
      <AgentDisclosure
        id={`${baseId}-content`}
        role="region"
        aria-labelledby={`${baseId}-trigger`}
        open={open}
      >
        <div className="ml-5 max-h-80 overflow-auto rounded-lg bg-field px-3 py-2 text-sm leading-6 wrap-anywhere">
          {children}
        </div>
      </AgentDisclosure>
    </div>
  )
}
