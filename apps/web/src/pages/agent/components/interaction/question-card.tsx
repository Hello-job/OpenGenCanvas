import { useAgentReview } from '@/pages/agent/hooks/use-agent-review'
import { AgentReviewPreview } from '@/pages/agent/components/interaction/agent-review-preview'
import { PersistenceContext } from '@/pages/canvas/components/context'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useContext, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  ApprovalCard,
  type ApprovalAnswers,
  type ApprovalQuestion,
} from '@/components/ui/beautiful-ui/approval-card'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { answerAgentInteraction, getAgentRun } from '@/pages/agent/services/agent'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { AgentInteraction, AgentInteractionResponse } from '@opengencanvas/client/types/agent'

export function QuestionCard({
  interaction,
  userId,
  stale,
}: {
  interaction: AgentInteraction
  userId: string
  stale: boolean
}) {
  const canvasId = useContext(PersistenceContext)?.controller.canvasId
  const review = useAgentReview(interaction, userId, canvasId)
  const reviewUnavailable = interaction.kind === 'review' && !review.isSuccess
  const client = useQueryClient()
  const [answers, setAnswers] = useState<ApprovalAnswers>(() =>
    Object.fromEntries(
      interaction.answers.map((answer) => [
        answer.questionId,
        { selected: answer.optionIds, custom: answer.text },
      ]),
    ),
  )
  const questions = useMemo<ApprovalQuestion[]>(
    () =>
      interaction.questions.map((item) => ({
        id: item.id,
        q: item.title,
        type: item.multiple ? 'checkbox' : 'radio',
        allowCustom: item.allowCustom,
        options: item.options.map((option) => ({ id: option.id, label: option.label })),
      })),
    [interaction.questions],
  )
  function acceptSourceAnswer(values: ApprovalAnswers) {
    setAnswers(values)
    void submit(values)
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef<AgentInteractionResponse | null>(null)
  const lock = useRef(false)
  const [unknown, setUnknown] = useState(false)
  async function submit(values: ApprovalAnswers) {
    if (lock.current || stale || reviewUnavailable || interaction.status !== 'pending') return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      if (pending.current) {
        const detail = await getAgentRun(interaction.runId, canvasId)
        const current = detail.interactions?.find((item) => item.id === interaction.id)
        if (!current || current.status !== 'pending') {
          client.setQueryData(['agent-run', userId, interaction.runId, canvasId], detail)
          pending.current = null
          setUnknown(false)
          return
        }
      }
      pending.current ??= {
        requestId: crypto.randomUUID(),
        expectedRevision: interaction.revision,
        answers: interaction.questions.map((question) => ({
          questionId: question.id,
          optionIds: values[question.id]?.selected ?? [],
          text: values[question.id]?.custom ?? '',
        })),
      }
      await answerAgentInteraction(interaction.id, pending.current, canvasId)
      pending.current = null
      setUnknown(false)
    } catch (cause) {
      const definite = cause instanceof APIError && cause.status < 500
      if (definite) pending.current = null
      setUnknown(!definite)
      setError(
        cause instanceof APIError && cause.status === 409
          ? '问题状态已变化，请核对最新状态。'
          : definite
            ? '请检查回答后重试。'
            : '回答提交结果待核对，请重新读取后重试。',
      )
    } finally {
      try {
        await Promise.all([
          client.invalidateQueries({ queryKey: ['agent-run', userId, interaction.runId] }),
          client.invalidateQueries({ queryKey: ['agent-session', userId, interaction.sessionId] }),
        ])
      } finally {
        setBusy(false)
        lock.current = false
      }
    }
  }
  if (interaction.status !== 'pending') {
    return interaction.status === 'answered' ? (
      <div
        data-slot="agent-question-answer"
        className="ml-auto w-fit max-w-[90%] rounded-2xl bg-contrast/[0.06] px-3.5 py-2.5"
      >
        <dl className="space-y-1 text-sm leading-6">
          {interaction.questions.map((question) => {
            const answer = interaction.answers.find((item) => item.questionId === question.id)
            const value = [
              ...(answer?.optionIds ?? []).map(
                (id) => question.options.find((option) => option.id === id)?.label ?? id,
              ),
              answer?.text,
            ]
              .filter(Boolean)
              .join('、')
            return (
              <div key={question.id}>
                <dt className="text-soft">{question.title}</dt>
                <dd className="wrap-anywhere whitespace-pre-wrap">{value || '未填写'}</dd>
              </div>
            )
          })}
        </dl>
      </div>
    ) : (
      <p className="py-1 text-sm text-soft">
        {interaction.status === 'expired' ? '问题已过期' : '提问已取消'}
      </p>
    )
  }
  return (
    <div className="flex min-h-0 flex-col rounded-[var(--radius-dialog)] bg-popover">
      {interaction.kind === 'review' &&
        (review.data ? (
          <AgentReviewPreview preview={review.data} userId={userId} stale={stale} />
        ) : review.isError ? (
          <FormError>
            {review.error.message}
            <Button size="sm" variant="ghost" onClick={() => void review.refetch()}>
              重新读取
            </Button>
          </FormError>
        ) : (
          <p role="status" className="p-3 text-sm text-soft">
            读取成果…
          </p>
        ))}
      <ApprovalCard
        key={interaction.id}
        questions={questions}
        initialAnswers={answers}
        disabled={busy || stale || unknown || reviewUnavailable}
        busy={busy}
        onSubmitted={acceptSourceAnswer}
      />
      {error && (
        <FormError>
          {error}
          {unknown && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy || stale}
              onClick={() => void submit(answers)}
            >
              核对并重试
            </Button>
          )}
        </FormError>
      )}
    </div>
  )
}
