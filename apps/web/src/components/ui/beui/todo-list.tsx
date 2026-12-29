// Adapted from beui.dev registry (MIT). See docs/ui-components.md.
'use client'
// beui.dev/components/agents/todo-list

import { ChevronDown, ListTodo } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react'
import { AgentDisclosure } from '@/components/ui/beui/agent-disclosure'
import { EASE_OUT, SPRING_LAYOUT, SPRING_SWAP } from '@opengencanvas/ui/lib/beui/ease'
import { cn } from '@opengencanvas/ui/lib/utils'

export type TodoItemStatus =
  | 'pending'
  | 'in-progress'
  | 'completed'
  | 'cancelled'
  | 'blocked'
  | 'failed'
  | 'skipped'

export interface TodoItem {
  id: string
  title: ReactNode
  status?: TodoItemStatus
  progress?: number
  detail?: ReactNode
}

export interface TodoListProps {
  items: TodoItem[]
  title?: ReactNode
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  collapseOnComplete?: boolean
  maxHeight?: number
  className?: string
  paused?: boolean
}

function statusLabel(status: TodoItemStatus) {
  if (status === 'in-progress') return '进行中'
  if (status === 'completed') return '已完成'
  if (status === 'cancelled') return '已取消'
  if (status === 'blocked') return '待处理'
  if (status === 'failed') return '失败'
  if (status === 'skipped') return '已跳过'
  return '待开始'
}

function TodoHeaderIcon({ complete }: { complete: boolean }) {
  const reduce = useReducedMotion() ?? false

  return (
    <span aria-hidden="true" className="relative grid size-6 shrink-0 place-items-center">
      <AnimatePresence initial={false} mode="popLayout">
        {complete ? (
          <motion.svg
            key="complete"
            viewBox="0 0 24 24"
            initial={reduce ? { opacity: 1 } : { opacity: 0, scale: 0.72 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={reduce ? { duration: 0 } : SPRING_SWAP}
            className="absolute size-3.5 overflow-visible text-foreground"
          >
            <circle cx="12" cy="12" r="9" fill="currentColor" />
            <motion.path
              d="M7.5 12.25 10.5 15.25 16.75 8.75"
              fill="none"
              stroke="white"
              strokeWidth="2.25"
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={reduce ? { pathLength: 1 } : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={reduce ? { duration: 0 } : { duration: 0.24, ease: EASE_OUT }}
            />
          </motion.svg>
        ) : (
          <motion.span
            key="todo"
            initial={reduce ? { opacity: 1 } : { opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.72 }}
            transition={reduce ? { duration: 0 } : SPRING_SWAP}
            className="absolute grid place-items-center text-soft"
          >
            <ListTodo className="size-3.5" />
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  )
}

function TodoStatusIcon({
  status,
  progress,
  paused,
}: {
  status: TodoItemStatus
  progress?: number
  paused: boolean
}) {
  const reduce = useReducedMotion() ?? false
  const normalizedProgress =
    progress === undefined ? 0.68 : Math.min(100, Math.max(0, progress)) / 100

  return (
    <motion.svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      initial={false}
      className={cn(
        'mx-0.5 size-3.5 shrink-0 overflow-visible text-soft',
        status === 'in-progress' && 'text-foreground',
        status === 'cancelled' && 'text-warning',
      )}
    >
      <motion.circle
        cx="12"
        cy="12"
        r="9"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeDasharray={status === 'pending' ? '2 3' : undefined}
        strokeLinecap="round"
        initial={false}
        animate={{ fillOpacity: status === 'completed' ? 0.06 : 0 }}
        transition={reduce ? { duration: 0 } : { duration: 0.18, ease: EASE_OUT }}
        className={cn(status === 'in-progress' && 'opacity-20')}
      />
      <motion.circle
        cx="12"
        cy="12"
        r="9"
        pathLength="1"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        initial={false}
        animate={{
          pathLength: status === 'in-progress' ? normalizedProgress : 0,
          opacity: status === 'in-progress' ? 1 : 0,
          rotate:
            status === 'in-progress' && progress === undefined && !reduce && !paused ? 360 : -90,
        }}
        transition={
          status === 'in-progress' && progress === undefined && !reduce && !paused
            ? { rotate: { duration: 1.1, repeat: Infinity, ease: 'linear' } }
            : reduce
              ? { duration: 0 }
              : SPRING_LAYOUT
        }
        style={{ transformOrigin: '12px 12px' }}
      />
      <motion.path
        d="M7.5 12.25 10.5 15.25 16.75 8.75"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={false}
        animate={{
          pathLength: status === 'completed' ? 1 : 0,
          opacity: status === 'completed' ? 1 : 0,
        }}
        transition={reduce ? { duration: 0 } : { duration: 0.24, ease: EASE_OUT }}
      />
      <motion.path
        d="M8.5 8.5 15.5 15.5M15.5 8.5 8.5 15.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        initial={false}
        animate={{
          pathLength: status === 'cancelled' ? 1 : 0,
          opacity: status === 'cancelled' ? 1 : 0,
        }}
        transition={reduce ? { duration: 0 } : { duration: 0.2, ease: EASE_OUT }}
      />
    </motion.svg>
  )
}

export function TodoList({
  items,
  title = '任务清单',
  open,
  defaultOpen = true,
  onOpenChange,
  collapseOnComplete = false,
  maxHeight = 248,
  className,
  paused = false,
}: TodoListProps) {
  const reduce = useReducedMotion() ?? false
  const baseId = useId()
  const triggerId = `${baseId}-trigger`
  const contentId = `${baseId}-content`
  const previousComplete = useRef(false)
  const [internalOpen, setInternalOpen] = useState(defaultOpen)
  const currentOpen = open ?? internalOpen
  const completed = items.filter((item) => item.status === 'completed').length
  const allComplete = items.length > 0 && completed === items.length

  const setOpen = useCallback(
    (next: boolean) => {
      if (open === undefined) setInternalOpen(next)
      onOpenChange?.(next)
    },
    [onOpenChange, open],
  )

  useEffect(() => {
    if (previousComplete.current && !allComplete) {
      setOpen(true)
    }
    if (!previousComplete.current && allComplete && collapseOnComplete) {
      setOpen(false)
    }
    previousComplete.current = allComplete
  }, [allComplete, collapseOnComplete, setOpen])

  return (
    <section
      aria-label="任务清单"
      className={cn('w-full overflow-hidden border-b border-line', className)}
    >
      <button
        id={triggerId}
        type="button"
        aria-expanded={currentOpen}
        aria-controls={contentId}
        onClick={() => setOpen(!currentOpen)}
        className="group flex min-h-8 w-full items-center gap-2 rounded-[var(--radius-control)] px-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-soft"
      >
        <TodoHeaderIcon complete={allComplete} />
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium text-foreground/90">{title}</h3>
        <span
          className={cn(
            'shrink-0 text-sm font-medium text-soft tabular-nums',
            allComplete && 'text-foreground',
          )}
        >
          <span className="sr-only">
            已完成 {completed} / {items.length} 项
          </span>
          <span aria-hidden="true" className="inline-flex">
            {completed}
            <span>/</span>
            <span>{items.length}</span>
          </span>
        </span>
        <motion.span
          aria-hidden="true"
          animate={{ rotate: currentOpen ? 180 : 0 }}
          transition={reduce ? { duration: 0 } : SPRING_SWAP}
          className="text-soft transition-colors group-hover:text-soft"
        >
          <ChevronDown className="size-3.5" />
        </motion.span>
      </button>

      <AgentDisclosure id={contentId} role="region" aria-labelledby={triggerId} open={currentOpen}>
        <div className="overflow-y-auto pb-1" style={{ maxHeight }}>
          {items.length ? (
            <ol aria-live="polite" className="space-y-0">
              <AnimatePresence initial={false} mode="popLayout">
                {items.map((item) => {
                  const status = item.status ?? 'pending'
                  return (
                    <motion.li
                      layout={reduce ? false : 'position'}
                      key={item.id}
                      initial={reduce ? { opacity: 1 } : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={reduce ? { opacity: 0 } : { opacity: 0, y: -3 }}
                      transition={
                        reduce
                          ? { duration: 0 }
                          : {
                              opacity: { duration: 0.18, ease: EASE_OUT },
                              y: SPRING_LAYOUT,
                              layout: SPRING_LAYOUT,
                            }
                      }
                      className="flex min-h-8 items-center gap-2 px-1"
                    >
                      <TodoStatusIcon status={status} progress={item.progress} paused={paused} />
                      <span className="sr-only">{statusLabel(status)}: </span>
                      <span
                        className={cn(
                          'min-w-0 flex-1 text-sm leading-5 wrap-anywhere',
                          status === 'pending' && 'text-soft',
                          status === 'in-progress' && 'text-foreground',
                          status === 'completed' && 'text-soft',
                          status === 'cancelled' && 'text-soft',
                        )}
                      >
                        <span className="relative inline-block max-w-full">
                          {item.title}
                          <motion.span
                            aria-hidden="true"
                            initial={false}
                            animate={{
                              scaleX: status === 'completed' ? 1 : 0,
                              opacity: status === 'completed' ? 1 : 0,
                            }}
                            transition={
                              reduce
                                ? { duration: 0 }
                                : { duration: 0.28, ease: EASE_OUT, delay: 0.06 }
                            }
                            className="absolute inset-x-0 top-1/2 h-px origin-left bg-current"
                          />
                        </span>
                      </span>
                      {item.detail ? (
                        <span className="shrink-0 text-sm text-soft">{item.detail}</span>
                      ) : null}
                    </motion.li>
                  )
                })}
              </AnimatePresence>
            </ol>
          ) : (
            <p className="px-1.5 py-2 text-sm text-soft">暂无任务</p>
          )}
        </div>
      </AgentDisclosure>
    </section>
  )
}
