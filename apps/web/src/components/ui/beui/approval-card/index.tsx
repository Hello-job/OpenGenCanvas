// Adapted from beui.dev/r/approval-card.json (MIT). See docs/ui-components.md.
'use client'
// beui.dev/components/agents/approval-card

import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleHelp,
  LoaderCircle,
  MessageSquareText,
  X,
} from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AgentDisclosure } from '@/components/ui/beui/agent-disclosure'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/beui/radio'
import { EASE_OUT, SPRING_SWAP } from '@opengencanvas/ui/lib/beui/ease'
import { cn } from '@opengencanvas/ui/lib/utils'
import type {
  ApprovalCardAnswer,
  ApprovalCardAnswers,
  ApprovalCardProps,
  ApprovalCardQuestion,
  ApprovalCardStatus,
} from './types'

export type {
  ApprovalCardAnswer,
  ApprovalCardAnswers,
  ApprovalCardOption,
  ApprovalCardProps,
  ApprovalCardQuestion,
  ApprovalCardStatus,
} from './types'

const EMPTY_ANSWER: ApprovalCardAnswer = { selected: [], custom: '' }

function getStatusLabel(status: ApprovalCardStatus) {
  if (status === 'submitting') return '提交中'
  if (status === 'approved') return '已允许'
  if (status === 'rejected') return '已拒绝'
  if (status === 'changes-requested') return '待修改'
  if (status === 'answered') return '已回答'
  return '待回答'
}

function getStatusClass(status: ApprovalCardStatus) {
  return status === 'rejected' || status === 'changes-requested' ? 'text-warning' : 'text-soft'
}
function getStatusBadgeClass(_status: ApprovalCardStatus) {
  return 'border-line bg-field text-soft'
}

function isAnswered(answer: ApprovalCardAnswer) {
  return answer.selected.length > 0 || Boolean(answer.custom?.trim())
}

function QuestionOptions({
  question,
  answer,
  disabled,
  onChange,
  onSingleSelect,
}: {
  question: ApprovalCardQuestion
  answer: ApprovalCardAnswer
  disabled: boolean
  onChange: (answer: ApprovalCardAnswer) => void
  onSingleSelect?: () => void
}) {
  const custom = answer.custom ?? ''

  return (
    <div className="mt-3">
      {question.options?.length ? (
        question.multiple ? (
          <div className="grid gap-0.5">
            {question.options.map((option) => (
              <Checkbox
                key={option.value}
                checked={answer.selected.includes(option.value)}
                disabled={disabled || option.disabled}
                label={option.label}
                description={option.description}
                onCheckedChange={(checked) =>
                  onChange({
                    ...answer,
                    selected: checked
                      ? [...answer.selected, option.value]
                      : answer.selected.filter((value) => value !== option.value),
                  })
                }
                className="min-h-9 rounded-lg px-1.5 py-1"
              />
            ))}
          </div>
        ) : (
          <RadioGroup
            value={answer.selected[0] ?? ''}
            onValueChange={(value) => {
              onChange({ selected: [value], custom: '' })
              onSingleSelect?.()
            }}
            aria-label={typeof question.title === 'string' ? question.title : '选择回答'}
            className="gap-0.5"
          >
            {question.options.map((option) => (
              <RadioGroupItem
                key={option.value}
                variant="card"
                value={option.value}
                label={option.label}
                description={option.description}
                disabled={disabled || option.disabled}
                className="min-h-9 rounded-lg px-1.5 py-1"
              />
            ))}
          </RadioGroup>
        )
      ) : null}

      {question.allowCustom ? (
        <Input
          aria-label="补充回答"
          maxLength={4000}
          value={custom}
          disabled={disabled}
          placeholder={question.customPlaceholder ?? '补充回答…'}
          onChange={(event) =>
            onChange({
              selected: question.multiple ? answer.selected : [],
              custom: event.target.value,
            })
          }
          className={cn('p-0.5', question.options?.length && 'mt-1.5')}
        />
      ) : null}
    </div>
  )
}

function ProgressDots({ current, ids }: { current: number; ids: string[] }) {
  const reduce = useReducedMotion()
  return (
    <span className="flex gap-1.5">
      <span className="sr-only">
        Question {current + 1} of {ids.length}
      </span>
      {ids.map((id, index) => (
        <motion.span
          key={id}
          aria-hidden="true"
          initial={{
            scale: index === current ? 1 : 0.75,
            opacity: index <= current ? 1 : 0.35,
          }}
          animate={{
            scale: index === current ? 1 : 0.75,
            opacity: index <= current ? 1 : 0.35,
          }}
          transition={reduce ? { duration: 0 } : SPRING_SWAP}
          className="size-1.5 rounded-full bg-foreground"
        />
      ))}
    </span>
  )
}

export function ApprovalCard({
  title = '等待确认',
  description,
  children,
  questions = [],
  status = 'pending',
  answers,
  defaultAnswers = {},
  onAnswersChange,
  step,
  defaultStep = 0,
  onStepChange,
  onSubmit,
  onApprove,
  onReject,
  onRequestChanges,
  onDismiss,
  approveLabel = '允许',
  submitLabel = '提交回答',
  result,
  className,
  disabled = false,
}: ApprovalCardProps) {
  const reduce = useReducedMotion() ?? false
  const [internalAnswers, setInternalAnswers] = useState<ApprovalCardAnswers>(defaultAnswers)
  const [internalStep, setInternalStep] = useState(defaultStep)
  const autoAdvanceTimer = useRef<number | undefined>(undefined)
  const currentAnswers = answers ?? internalAnswers
  const currentStep = Math.min(Math.max(0, step ?? internalStep), Math.max(0, questions.length - 1))
  const question = questions[currentStep]
  const questionMode = questions.length > 0
  const multipleQuestions = questions.length > 1
  const pending = status === 'pending'
  const busy = status === 'submitting'
  const interactive = pending || busy
  const currentAnswer = question ? (currentAnswers[question.id] ?? EMPTY_ANSWER) : EMPTY_ANSWER
  const displayTitle = question?.title ?? title
  const statusLabel = getStatusLabel(status)

  const clearAutoAdvance = useCallback(() => {
    if (autoAdvanceTimer.current === undefined) return
    window.clearTimeout(autoAdvanceTimer.current)
    autoAdvanceTimer.current = undefined
  }, [])

  useEffect(() => clearAutoAdvance, [clearAutoAdvance])

  const setAnswers = useCallback(
    (next: ApprovalCardAnswers) => {
      if (answers === undefined) setInternalAnswers(next)
      onAnswersChange?.(next)
    },
    [answers, onAnswersChange],
  )

  const setStep = (next: number) => {
    clearAutoAdvance()
    if (step === undefined) setInternalStep(next)
    onStepChange?.(next)
  }

  const updateCurrentAnswer = (next: ApprovalCardAnswer) => {
    if (!question) return
    setAnswers({ ...currentAnswers, [question.id]: next })
  }

  const continueQuestion = () => {
    if (currentStep < questions.length - 1) {
      setStep(currentStep + 1)
      return
    }
    onSubmit?.(currentAnswers)
  }

  const queueAutoAdvance = () => {
    if (
      !question ||
      question.multiple ||
      question.autoAdvance === false ||
      currentStep >= questions.length - 1 ||
      busy ||
      disabled
    ) {
      return
    }

    clearAutoAdvance()
    autoAdvanceTimer.current = window.setTimeout(() => {
      setStep(currentStep + 1)
    }, 240)
  }

  return (
    <div
      data-state={status}
      aria-busy={busy}
      className={cn('w-full overflow-hidden rounded-2xl bg-muted p-4 text-sm', className)}
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className={cn(
            'grid size-5 shrink-0 place-items-center text-muted-foreground',
            getStatusClass(status),
          )}
        >
          {busy ? (
            <LoaderCircle className={cn('size-3.5', !reduce && 'animate-spin')} />
          ) : interactive ? (
            questionMode ? (
              <CircleHelp className="size-3.5" />
            ) : (
              <MessageSquareText className="size-3.5" />
            )
          ) : status === 'rejected' ? (
            <X className="size-3.5" />
          ) : (
            <Check className="size-3.5" />
          )}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-start gap-3">
            <h3 className="min-w-0 flex-1 text-sm leading-5 font-medium text-foreground">
              {displayTitle}
            </h3>
            {questionMode && interactive ? (
              multipleQuestions ? (
                <span className="shrink-0 text-sm text-muted-foreground/65 tabular-nums">
                  {currentStep + 1}/{questions.length}
                </span>
              ) : null
            ) : (
              <span
                className={cn(
                  'shrink-0 rounded-full border px-2 py-0.5 text-sm font-medium transition-colors',
                  getStatusBadgeClass(status),
                )}
              >
                {statusLabel}
              </span>
            )}
            {onDismiss ? (
              <button
                type="button"
                aria-label="关闭"
                onClick={onDismiss}
                className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="size-3.5" />
              </button>
            ) : null}
          </div>

          <AgentDisclosure open={interactive}>
            {questionMode && question ? (
              <AnimatePresence initial={false} mode="wait">
                <motion.div
                  key={question.id}
                  initial={reduce ? { opacity: 1 } : { opacity: 0, x: 8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, x: -6 }}
                  transition={{ duration: reduce ? 0 : 0.2, ease: EASE_OUT }}
                >
                  {question.description ? (
                    <p className="mt-1 leading-5 text-muted-foreground">{question.description}</p>
                  ) : null}
                  <QuestionOptions
                    question={question}
                    answer={currentAnswer}
                    disabled={busy || disabled}
                    onChange={updateCurrentAnswer}
                    onSingleSelect={queueAutoAdvance}
                  />
                </motion.div>
              </AnimatePresence>
            ) : (
              <div>
                {description ? (
                  <p className="mt-1 leading-5 text-muted-foreground">{description}</p>
                ) : null}
                {children ? <div className="mt-3">{children}</div> : null}
              </div>
            )}

            {questionMode ? (
              <div className="mt-4 flex items-center gap-3">
                {multipleQuestions ? (
                  <>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="上一题"
                      disabled={disabled || busy || currentStep === 0}
                      onClick={() => setStep(currentStep - 1)}
                      className="rounded-full"
                    >
                      <ArrowLeft className="size-3.5" />
                    </Button>
                    <ProgressDots current={currentStep} ids={questions.map((item) => item.id)} />
                  </>
                ) : null}
                <Button
                  size={currentStep === questions.length - 1 ? 'sm' : 'icon'}
                  aria-label={currentStep === questions.length - 1 ? '提交回答' : '下一题'}
                  disabled={disabled || busy || !isAnswered(currentAnswer)}
                  onClick={continueQuestion}
                  className="ml-auto rounded-full"
                >
                  {busy ? (
                    <LoaderCircle className={cn('size-3.5', !reduce && 'animate-spin')} />
                  ) : currentStep === questions.length - 1 ? (
                    <>
                      {submitLabel}
                      <ArrowRight className="size-3.5" />
                    </>
                  ) : (
                    <ArrowRight className="size-3.5" />
                  )}
                </Button>
              </div>
            ) : (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  disabled={busy || disabled}
                  onClick={onApprove}
                  className="rounded-full"
                >
                  {approveLabel}
                </Button>
                {onRequestChanges ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busy || disabled}
                    onClick={onRequestChanges}
                    className="rounded-full"
                  >
                    Request changes
                  </Button>
                ) : null}
                {onReject ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy || disabled}
                    onClick={onReject}
                    className="rounded-full text-muted-foreground hover:text-foreground"
                  >
                    Reject
                  </Button>
                ) : null}
              </div>
            )}
          </AgentDisclosure>

          {!interactive ? (
            <p className="mt-1 text-sm text-muted-foreground">{result ?? statusLabel}</p>
          ) : null}
        </div>
      </div>
    </div>
  )
}
