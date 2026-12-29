import { cn } from '@opengencanvas/ui/lib/utils'
// Adapted from Beautiful UI approval-card.tsx (MIT, Shane Levine, 2026).
// Source registry and controlled-state adaptations: docs/beautifului-agent-port.md.
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { useReducedMotion } from 'motion/react'
import { ChevronUp, ChevronDown } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import GlideMenu from '@/components/ui/beautiful-ui/glide-menu'
import './motion.css'
export type ApprovalQuestion = {
  id: string
  q: string
  type: 'radio' | 'checkbox'
  options: { id: string; label: string }[]
  allowCustom: boolean
}
export type ApprovalAnswers = Record<string, { selected: string[]; custom: string }>
export function ApprovalCard({
  questions,
  initialAnswers = {},
  disabled = false,
  busy = false,
  onSubmitted,
}: {
  questions: ApprovalQuestion[]
  initialAnswers?: ApprovalAnswers
  disabled?: boolean
  busy?: boolean
  onSubmitted: (answers: ApprovalAnswers) => void
}) {
  const headingId = useId()
  const reduce = useReducedMotion()
  const [qi, setQi] = useState(0)
  const [answers, setAnswers] = useState<Record<number, number[]>>(() =>
    Object.fromEntries(
      questions.map((q, i) => [
        i,
        q.options.flatMap((o, j) => (initialAnswers[q.id]?.selected.includes(o.id) ? [j] : [])),
      ]),
    ),
  )
  const [custom, setCustom] = useState<Record<number, string>>(() =>
    Object.fromEntries(questions.map((q, i) => [i, initialAnswers[q.id]?.custom ?? ''])),
  )
  const headingRef = useRef<HTMLHeadingElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const previousQuestion = useRef(qi)
  const last = qi === questions.length - 1
  const hasAnswer = (answers[qi]?.length ?? 0) > 0 || !!custom[qi]?.trim()
  const t = { customPlaceholder: questions[qi]?.options.length ? '其他，请填写…' : '请输入回答…' }
  useLayoutEffect(() => {
    if (previousQuestion.current === qi) return
    previousQuestion.current = qi
    if (bodyRef.current) bodyRef.current.scrollTop = 0
    headingRef.current?.focus({ preventScroll: true })
  }, [qi])
  const goTo = (next: number) => {
    setQi(Math.min(Math.max(next, 0), questions.length - 1))
  }
  const advance = () => {
    if (disabled || !hasAnswer) return
    if (!last) {
      goTo(qi + 1)
      return
    }
    const missing = questions.findIndex((_, i) => !(answers[i]?.length || custom[i]?.trim()))
    if (missing >= 0) {
      goTo(missing)
      return
    }
    onSubmitted(
      Object.fromEntries(
        questions.map((q, i) => [
          q.id,
          {
            selected: (answers[i] ?? []).map((index) => q.options[index].id),
            custom: custom[i]?.trim() ?? '',
          },
        ]),
      ),
    )
  }
  const toggle = (index: number) => {
    if (disabled) return
    const radio = questions[qi].type === 'radio'
    setAnswers((current) => ({
      ...current,
      [qi]: radio
        ? [index]
        : (current[qi] ?? []).includes(index)
          ? current[qi].filter((i) => i !== index)
          : [...(current[qi] ?? []), index],
    }))
    if (radio) {
      setCustom((current) => ({ ...current, [qi]: '' }))
      if (!last) goTo(qi + 1)
    }
  }
  if (!questions.length) return null
  return (
    <div className="beautiful-agent flex min-h-0 w-full min-w-0 flex-col">
      <div
        className="relative flex min-h-0 flex-col overflow-hidden rounded-[var(--radius-content)] border border-border bg-field"
        style={{ animation: reduce ? undefined : 'beautiful-fade-up 180ms ease-out both' }}
      >
        <div ref={bodyRef} className="min-h-0 overflow-y-auto overscroll-contain p-3.5">
          <div aria-live="polite">
            {questions.map((question, qIdx) => {
              if (qIdx !== qi) return null
              const picked = answers[qIdx] ?? []
              return (
                <div key={question.id}>
                  <h3
                    ref={headingRef}
                    id={`${headingId}-${qIdx}`}
                    tabIndex={-1}
                    className="text-sm font-medium text-foreground outline-none"
                  >
                    {question.q}
                  </h3>
                  <GlideMenu
                    className="mt-2.5 flex flex-col gap-1"
                    highlightClassName="inset-x-0 rounded-[var(--radius-control)] bg-muted"
                  >
                    {question.options.map((option, i) => {
                      const on = picked.includes(i)
                      return (
                        <button
                          key={option.id}
                          type="button"
                          data-menu-row
                          aria-pressed={on}
                          disabled={disabled}
                          onClick={() => toggle(i)}
                          className="relative z-10 flex min-h-10 items-center gap-2 rounded-[var(--radius-control)] py-1.5 pr-2 pl-1 text-left transition-colors duration-100"
                        >
                          <span
                            className={cn(
                              `flex size-4 shrink-0 items-center justify-center transition-colors duration-200 ${question.type === 'radio' ? 'rounded-full' : 'rounded-[5px]'} ${on ? 'bg-foreground text-background' : 'text-transparent shadow-[inset_0_0_0_1.5px_var(--line-strong)]'}`,
                            )}
                          >
                            {question.type === 'radio' ? (
                              <span
                                className="size-1.5 rounded-full bg-background transition-transform duration-200"
                                style={{ transform: on ? 'scale(1)' : 'scale(0)' }}
                              />
                            ) : (
                              <svg
                                width="14"
                                height="14"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="3"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="M20 6L9 17l-5-5" />
                              </svg>
                            )}
                          </span>
                          <span
                            className={cn(
                              `text-sm leading-5 transition-colors duration-200 ${on ? 'text-foreground' : 'text-soft'}`,
                            )}
                          >
                            {option.label}
                          </span>
                        </button>
                      )
                    })}
                    {(question.allowCustom || !question.options.length) && (
                      <label
                        data-menu-row
                        className="relative z-10 flex items-center gap-1.5 rounded-[var(--radius-control)] py-1 pr-2 pl-1 transition-colors duration-100"
                      >
                        <input
                          disabled={disabled}
                          value={custom[qIdx] ?? ''}
                          onChange={(event) => {
                            setCustom((current) => ({ ...current, [qIdx]: event.target.value }))
                            if (question.type === 'radio')
                              setAnswers((current) => ({ ...current, [qIdx]: [] }))
                          }}
                          onKeyDown={(event) => {
                            if (
                              event.key === 'Enter' &&
                              !event.nativeEvent.isComposing &&
                              hasAnswer &&
                              !disabled
                            ) {
                              event.preventDefault()
                              advance()
                            }
                          }}
                          placeholder={t.customPlaceholder}
                          aria-label={`${question.q}：自定义回答`}
                          className="min-h-10 min-w-0 flex-1 bg-transparent pl-1.5 text-sm text-foreground outline-none placeholder:text-muted-foreground"
                        />
                      </label>
                    )}
                  </GlideMenu>
                </div>
              )
            })}
          </div>
        </div>

        {/* footer — step nav (rolling counter) + pill actions */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line px-3 py-2">
          <div
            className={
              questions.length > 1 ? 'flex items-center gap-1 text-muted-foreground' : 'hidden'
            }
          >
            <button
              type="button"
              aria-label="上一题"
              disabled={disabled || qi <= 0}
              onClick={() => goTo(qi - 1)}
              className="flex size-8 items-center justify-center rounded-[5px] transition-colors duration-100 enabled:hover:text-foreground disabled:opacity-30"
            >
              <ChevronUp className="size-3.5" />
            </button>
            <span
              className="inline-flex items-center text-sm font-medium text-muted-foreground tabular-nums"
              style={{ letterSpacing: '-0.1px', lineHeight: 1 }}
            >
              {qi + 1} / {questions.length}
            </span>
            <button
              type="button"
              aria-label="下一题"
              disabled={disabled || last}
              onClick={() => goTo(qi + 1)}
              className="flex size-8 items-center justify-center rounded-[5px] transition-colors duration-100 enabled:hover:text-foreground disabled:opacity-30"
            >
              <ChevronDown className="size-3.5" />
            </button>
          </div>

          <div className="-mr-0.5 ml-auto flex items-center gap-1.5">
            <Button variant="primary" size="sm" disabled={disabled || !hasAnswer} onClick={advance}>
              {busy ? '提交中…' : last ? '确认并继续' : '下一题'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
