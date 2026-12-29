import type { ReactNode } from 'react'
import { CircleAlert } from 'lucide-react'
import { Alert } from '@opengencanvas/ui/components/ui/alert'

export function RunIssueCard({
  title,
  description,
  actions,
  slot = 'run-issue-card',
  role = 'alert',
}: {
  title: string
  description?: string
  actions?: ReactNode
  slot?: string
  role?: 'alert' | 'status'
}) {
  return (
    <div
      data-slot={slot}
      className="rounded-[var(--radius-content)] border border-border bg-card p-4"
    >
      <Alert role={role} className="flex items-start gap-2 text-foreground">
        <CircleAlert aria-hidden className="mt-1 size-3.5 shrink-0 text-warning" />
        <div className="min-w-0">
          <p className="font-medium">{title}</p>
          {description && <p className="mt-1 text-muted-foreground">{description}</p>}
        </div>
      </Alert>
      {actions && <div className="mt-4 flex flex-wrap justify-end gap-2">{actions}</div>}
    </div>
  )
}
