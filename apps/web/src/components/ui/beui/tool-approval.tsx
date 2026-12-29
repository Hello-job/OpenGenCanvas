'use client'
// beui.dev/components/agents/tool-approval

import { Check, CircleAlert, LoaderCircle, ShieldCheck, X } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { AgentDisclosure, AgentDisclosureTrigger } from '@/components/ui/beui/agent-disclosure'
import { EASE_OUT, SPRING_PRESS } from '@opengencanvas/ui/lib/beui/ease'
import { cn } from '@opengencanvas/ui/lib/utils'

export type ToolApprovalStatus =
  | 'pending'
  | 'approving'
  | 'approved'
  | 'denied'
  | 'cancelled'
  | 'running'
  | 'complete'
  | 'error'

export interface ToolApprovalParameter {
  id: string
  label: ReactNode
  value: ReactNode
}

export interface ToolApprovalProps {
  tool?: ReactNode
  title?: ReactNode
  description?: ReactNode
  parameters?: ToolApprovalParameter[]
  status?: ToolApprovalStatus
  statusLabel?: ReactNode
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  onApprove?: () => void
  onAlwaysAllow?: () => void
  onDeny?: () => void
  className?: string
  disabled?: boolean
  compact?: boolean
  icon?: ReactNode
}

function getStatusCopy(status: ToolApprovalStatus) {
  if (status === 'approving') return '提交中'
  if (status === 'approved') return '已批准'
  if (status === 'cancelled') return '已取消'
  if (status === 'denied') return '已拒绝'
  if (status === 'running') return '生成中'
  if (status === 'complete') return '已保存'
  if (status === 'error') return '未完成'
  return '待确认'
}

function getStatusBadgeClass(_status: ToolApprovalStatus) {
  return 'border-border bg-muted text-muted-foreground'
}

export function ToolApproval({
  tool,
  title = '确认生成？',
  description,
  parameters = [],
  status = 'pending',
  statusLabel,
  open,
  defaultOpen = false,
  onOpenChange,
  onApprove,
  onAlwaysAllow,
  onDeny,
  className,
  disabled = false,
  compact = false,
  icon,
}: ToolApprovalProps) {
  const reduce = useReducedMotion() ?? false
  const baseId = useId()
  const detailsId = `${baseId}-details`
  const previousStatus = useRef(status)
  const [internalOpen, setInternalOpen] = useState(defaultOpen)
  const currentOpen = open ?? internalOpen
  const setOpen = useCallback(
    (next: boolean) => {
      if (open === undefined) setInternalOpen(next)
      onOpenChange?.(next)
    },
    [onOpenChange, open],
  )
  const busy = status === 'approving' || status === 'running'
  const pending = status === 'pending'
  const error = status === 'error'

  useEffect(() => {
    if (previousStatus.current === 'pending' && status !== 'pending') {
      setOpen(false)
    }
    previousStatus.current = status
  }, [setOpen, status])

  if (compact)
    return (
      <div
        role="group"
        aria-label={typeof title === 'string' ? title : '生成确认'}
        aria-busy={busy}
        data-state={status}
        data-slot="tool-approval"
        className={cn(
          'flex flex-wrap items-center gap-2 rounded-xl border border-line bg-field p-3 text-sm',
          className,
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2 font-medium">
          <span aria-hidden="true" className="shrink-0 text-soft">
            {busy ? (
              <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" />
            ) : (
              (icon ?? <ShieldCheck className="size-3.5" />)
            )}
          </span>
          <span className="whitespace-nowrap">{title}</span>
        </div>
        <div className="ml-auto flex shrink-0 items-center justify-end gap-1">
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled || busy || !pending}
            onClick={onDeny}
          >
            取消
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={disabled || busy || !pending}
            onClick={onApprove}
          >
            {busy ? '提交中…' : '确认生成'}
          </Button>
        </div>
      </div>
    )

  return (
    <div
      data-state={status}
      aria-busy={busy}
      className={cn(
        'w-full overflow-hidden rounded-2xl border border-border/60 bg-muted/20 text-sm',
        className,
      )}
    >
      <div className="flex items-start gap-2 p-3">
        <span
          aria-hidden="true"
          className={cn(
            'mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl border border-border/60 bg-background text-muted-foreground',
            error && 'text-destructive',
          )}
        >
          {busy ? (
            <LoaderCircle className={cn('size-3.5', !reduce && 'animate-spin')} />
          ) : error ? (
            <CircleAlert className="size-3.5" />
          ) : status === 'denied' ? (
            <X className="size-3.5" />
          ) : status === 'approved' || status === 'complete' ? (
            <Check className="size-3.5" />
          ) : (
            <ShieldCheck className="size-3.5" />
          )}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="font-medium text-foreground">{title}</div>
              <div className="mt-0.5 truncate text-sm text-muted-foreground">{tool}</div>
            </div>
            <span
              className={cn(
                'shrink-0 rounded-full border px-2 py-0.5 text-sm font-medium transition-colors',
                getStatusBadgeClass(status),
              )}
            >
              {statusLabel ?? getStatusCopy(status)}
            </span>
          </div>
          {description ? (
            <p className="mt-2 leading-5 text-muted-foreground">{description}</p>
          ) : null}

          {parameters.length ? (
            <AgentDisclosureTrigger
              open={currentOpen}
              aria-controls={detailsId}
              onClick={() => setOpen(!currentOpen)}
              className="mt-2 px-0 font-medium"
            >
              生成详情
            </AgentDisclosureTrigger>
          ) : null}
        </div>
      </div>

      <AgentDisclosure id={detailsId} open={currentOpen}>
        <dl className="mx-4 mb-4 grid gap-2 rounded-xl border border-border/50 bg-background/70 p-3">
          {parameters.map((parameter) => (
            <div
              key={parameter.id}
              className="grid grid-cols-[64px_minmax(0,1fr)] items-center gap-3 text-sm"
            >
              <dt className="text-muted-foreground">{parameter.label}</dt>
              <dd className="min-w-0 break-words text-foreground/85">{parameter.value}</dd>
            </div>
          ))}
        </dl>
      </AgentDisclosure>

      <AnimatePresence initial={false}>
        {pending ? (
          <motion.div
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduce ? 0.12 : 0.22, ease: EASE_OUT }}
            className="flex flex-wrap items-center gap-2 border-t border-border/60 px-4 py-3"
          >
            <motion.button
              type="button"
              disabled={disabled}
              onClick={onApprove}
              whileTap={reduce ? undefined : { scale: 0.97 }}
              transition={SPRING_PRESS}
              className="min-h-8 rounded-xl bg-foreground px-3 py-1.5 text-sm font-medium text-background outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              确认生成
            </motion.button>
            {onAlwaysAllow ? (
              <motion.button
                type="button"
                onClick={onAlwaysAllow}
                whileTap={reduce ? undefined : { scale: 0.97 }}
                transition={SPRING_PRESS}
                className="min-h-8 rounded-xl border border-border/60 bg-background px-3 py-1.5 text-sm font-medium text-foreground transition-colors outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
              >
                Always allow
              </motion.button>
            ) : null}
            <button
              type="button"
              disabled={disabled}
              onClick={onDeny}
              className="min-h-8 rounded-xl px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              拒绝
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
