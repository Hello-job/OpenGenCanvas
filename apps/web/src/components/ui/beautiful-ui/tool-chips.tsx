// Adapted from Beautiful UI tool-chips.tsx (MIT, Shane Levine, 2026).
// Flattened operation rows with Beui controls. See docs/ui-components.md.
import { useId, useState, type ReactNode } from 'react'
import { FileText, Pencil, Terminal } from 'lucide-react'
import { AgentDisclosure, AgentDisclosureTrigger } from '@/components/ui/beui/agent-disclosure'
import { LoaderGrid } from '@/components/ui/beautiful-ui/loading-state'
import { cn } from '@opengencanvas/ui/lib/utils'

export type ToolStep = {
  id: string
  icon: string
  label: string
  chip: string
  defaultOpen?: boolean
  pending?: boolean
  failed?: boolean
  mono?: boolean
  detailMono?: boolean
  detail: { text: string; tone?: 'add' }[]
  content?: ReactNode
}

function ToolRow({ row }: { row: ToolStep }) {
  const bodyId = useId()
  const [manualOpen, setOpen] = useState<boolean | null>(null)
  const open = manualOpen ?? row.defaultOpen ?? !!row.failed
  const detail = row.detail.filter((line) => line.text !== row.chip && line.text !== row.label)
  const summary = row.chip.startsWith(`${row.label} · `)
    ? row.chip.slice(row.label.length + 3)
    : row.chip
  const expandable = detail.length > 0 || !!row.content
  const Icon = row.icon === 'read' ? FileText : row.icon === 'write' ? Pencil : Terminal
  const heading = (
    <>
      <span
        className="relative flex size-3.5 shrink-0 items-center justify-center"
        aria-hidden="true"
      >
        {row.pending ? (
          <LoaderGrid delays={[0, 90, 180, 90, 180, 270, 0, 90, 180]} dur={650} round />
        ) : (
          <Icon className="size-3.5" />
        )}
      </span>
      <span className="shrink-0 font-normal">{row.label}</span>
      {summary && summary !== row.label && (
        <span className={cn('min-w-0 wrap-anywhere', row.mono && 'font-mono')}>{summary}</span>
      )}
    </>
  )
  return (
    <div className="min-w-0" data-slot="tool-row" aria-busy={!!row.pending}>
      {expandable ? (
        <AgentDisclosureTrigger
          open={open}
          className={cn(
            '-mx-1.5 h-auto min-h-8 max-w-full justify-start px-1.5 py-1 text-left',
            row.failed ? 'text-error' : 'text-soft',
          )}
          aria-controls={bodyId}
          onClick={() => setOpen(!open)}
        >
          {heading}
        </AgentDisclosureTrigger>
      ) : (
        <div
          className={cn(
            'flex min-h-8 items-center gap-1.5 py-1 text-sm',
            row.failed ? 'text-error' : 'text-soft',
          )}
        >
          {heading}
        </div>
      )}
      {expandable && (
        <AgentDisclosure id={bodyId} open={open}>
          {open && (
            <div className="space-y-1 py-1 pl-5 text-sm text-soft">
              {detail.map((line, index) => (
                <p
                  key={index}
                  className={cn(
                    'wrap-anywhere whitespace-pre-wrap',
                    row.detailMono && 'font-mono',
                    line.tone === 'add' && 'text-foreground',
                  )}
                >
                  {line.text}
                </p>
              ))}
              {row.content}
            </div>
          )}
        </AgentDisclosure>
      )}
    </div>
  )
}

export function ToolChips({ steps, className }: { steps: ToolStep[]; className?: string }) {
  return (
    <div className={cn('w-full min-w-0 space-y-1 pb-1 text-sm', className)}>
      {steps.map((row) => (
        <ToolRow key={row.id} row={row} />
      ))}
    </div>
  )
}
