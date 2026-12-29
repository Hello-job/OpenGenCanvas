import { AgentDisclosureTrigger } from '@/components/ui/beui/agent-disclosure'
import { cn } from '@opengencanvas/ui/lib/utils'
import { ListChecks } from 'lucide-react'
// Adapted from Beautiful UI thinking-state.tsx (MIT, Shane Levine, 2026).
// Source registry and controlled-state adaptations: docs/beautifului-agent-port.md.
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import './motion.css'
export type ThinkingRow = {
  id: string
  primary: ReactNode
  secondary?: string
  mono?: boolean
  add?: number
  del?: number
}
export function ThinkingState({
  rows,
  working = false,
  active = '思考中',
  done = '思考过程',
  variant = 'Reasoning',
  icon,
}: {
  rows: ThinkingRow[]
  working?: boolean
  active?: string
  done?: string
  variant?: 'Reasoning' | 'Steps'
  icon?: ReactNode
}) {
  const traceId = useId()
  const [expanded, setExpanded] = useState(false)
  const v = { rows, active, done }
  const visible = rows.length
  const traceRef = useRef<HTMLDivElement>(null)
  const [lineHeight, setLineHeight] = useState(0)
  useLayoutEffect(() => {
    const element = traceRef.current
    if (!element) return
    const measure = () => setLineHeight(element.offsetHeight)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [expanded])
  return (
    <div
      data-slot="agent-thinking"
      className="beautiful-agent flex w-full min-w-0 flex-col"
      style={{}}
    >
      {/* header — shared across variants */}
      <AgentDisclosureTrigger
        open={expanded}
        revealChevronOnHover
        aria-label={working ? active : done}
        aria-controls={traceId}
        onClick={() => setExpanded((current) => !current)}
        className="-mx-1.5"
      >
        {icon ? (
          <span className="flex shrink-0 transition-colors duration-200">{icon}</span>
        ) : (
          <ListChecks className="size-3.5" aria-hidden />
        )}
        <span role="status" className="contents">
          {working ? (
            <span className="beautiful-shimmer text-sm font-medium">{v.active}</span>
          ) : (
            <span
              className="text-sm font-medium whitespace-nowrap"
              style={{ animation: 'beautiful-fade-in 350ms ease-out both' }}
            >
              {v.done}
            </span>
          )}
        </span>
      </AgentDisclosureTrigger>

      {/* expandable trace */}
      <div
        id={traceId}
        inert={!expanded}
        aria-hidden={!expanded}
        className="grid transition-[grid-template-rows,opacity] duration-400 motion-reduce:transition-none"
        style={{
          gridTemplateRows: expanded ? '1fr' : '0fr',
          opacity: expanded ? 1 : 0,
          transitionTimingFunction: 'cubic-bezier(0.23, 1, 0.32, 1)',
        }}
      >
        <div className="overflow-hidden">
          <div className="relative mt-1 ml-[5px] pl-4">
            <span
              aria-hidden
              className="absolute left-[3px] w-px bg-line"
              style={{
                top: -8,
                height: lineHeight ? lineHeight - 2 : 0,
                transition: 'height 500ms cubic-bezier(0.23,1,0.32,1)',
              }}
            />
            <div ref={traceRef} className="flex flex-col gap-1 py-1">
              {v.rows.map((row, i) => {
                const content = (
                  <>
                    {variant === 'Steps' &&
                      (i < visible - 1 || !working ? (
                        <svg
                          width="14"
                          height="14"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="var(--ink-3)"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="shrink-0"
                        >
                          <path d="M20 6L9 17l-5-5" />
                        </svg>
                      ) : (
                        <span
                          className="size-3.5 shrink-0 rounded-full border-[1.5px] border-line border-t-soft motion-reduce:animate-none!"
                          style={{ animation: 'beautiful-spin 700ms linear infinite' }}
                        />
                      ))}
                    <span
                      className={cn(
                        `min-w-0 text-sm wrap-anywhere ${variant === 'Reasoning' ? 'leading-relaxed whitespace-normal text-soft' : 'font-medium text-foreground'} `,
                      )}
                    >
                      {row.primary}
                    </span>
                    {row.secondary && (
                      <span
                        className={cn(
                          `shrink-0 text-sm text-muted-foreground ${row.mono ? 'font-mono' : ''}`,
                        )}
                      >
                        {row.secondary}
                      </span>
                    )}
                    {row.add !== undefined && (
                      <span className="shrink-0 font-mono text-sm tabular-nums">
                        <span className="text-foreground">+{row.add}</span>{' '}
                        <span className="text-error">−{row.del}</span>
                      </span>
                    )}
                  </>
                )
                const rowClass =
                  'flex min-h-8 w-full items-center gap-2 rounded-[var(--radius-control)] px-1.5 py-0.5 text-left'
                const animation = undefined

                return (
                  <div key={row.id} className={rowClass} style={animation}>
                    {content}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
