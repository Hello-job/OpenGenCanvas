import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { Check, Clock3 } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ToolChips } from '@/components/ui/beautiful-ui/tool-chips'
import { AgentUserMessage } from '@/pages/agent/components/conversation/agent-user-message'
import { AgentResponse } from '@/pages/agent/components/conversation/agent-response'
import { AgentRunStatus } from '@/pages/agent/components/conversation/agent-run-status'
import { directorToolActivity } from '@/pages/canvas/director/utils/agent-presentation'
import { publicText, agentRunActive } from '@/pages/agent'
import { apiErrorMessage } from '@opengencanvas/client/services/api/auth'
import type { DirectorConversationTurn } from '@/types/director'
import type { AgentStep } from '@opengencanvas/client/types/agent'
import type { DirectorGenerationController } from '@/pages/canvas/director/hooks/use-director-generation'

export function DirectorChatTurn({
  turn,
  controller: c,
  readOnly,
}: {
  turn: DirectorConversationTurn
  controller: DirectorGenerationController
  readOnly: boolean
}) {
  const active = agentRunActive(turn.run)
  const failed = ['failed', 'cancelled', 'interrupted', 'blocked'].includes(turn.run.status)
  const uncertain = turn.run.status === 'uncertain'
  const issue = c.issue?.requestId === turn.run.requestId ? c.issue : null
  const source = turn.messages.find((message) => message.role === 'user')
  const saved =
    c.saveConfirmed &&
    (c.application?.requestId === turn.run.requestId ? c.application.saved : true)
  const applied =
    c.node.data.director?.generation?.requestId === turn.run.requestId &&
    c.node.data.director.generation.status === 'applied'
  const dismissed =
    c.node.data.director?.generation?.requestId === turn.run.requestId &&
    c.node.data.director.generation.status === 'dismissed'
  const userText = source ? publicText(source.content) : ''
  const texts = new Set<string>()
  const records = turn.steps.flatMap<{
    key: string
    step: AgentStep | null
    text: string
    streaming?: boolean
  }>((step) => {
    if (step.kind === 'tool') return [{ key: `tool-${step.id}`, step, text: '' }]
    if (turn.legacy) return []
    const message = turn.messages.find(
      (item) => item.role === 'assistant' && item.content.stepId === step.id,
    )
    const text = message ? publicText(message.content) : step.previewText
    if (!text || texts.has(text)) return []
    texts.add(text)
    return [
      {
        key: `text-${step.id}`,
        step: null,
        text,
        streaming: turn.run.status === 'running' && step.outcome === 'pending',
      },
    ]
  })
  const orphanTexts = turn.legacy
    ? []
    : turn.messages
        .filter(
          (message) =>
            message.role === 'assistant' &&
            !texts.has(publicText(message.content)) &&
            !message.content.stepId,
        )
        .map((message) => publicText(message.content))
        .filter(Boolean)
  return (
    <article
      className="group/turn min-w-0 space-y-2 py-4 first:pt-1"
      data-director-turn={turn.run.requestId}
    >
      <AgentUserMessage id={source ? String(source.id) : turn.run.requestId} text={userText} />
      <div className="space-y-2">
        {records.map((record) =>
          record.step ? (
            <ToolChips key={record.key} steps={[directorToolActivity(record.step, active)]} />
          ) : (
            <AgentResponse
              key={record.key}
              text={record.text}
              streaming={!!record.streaming}
              followUps={false}
              disabled={readOnly || c.busy}
              onCompose={c.setDraft}
            />
          ),
        )}
        {orphanTexts.map((text, index) => (
          <AgentResponse
            key={index}
            text={text}
            streaming={false}
            followUps={false}
            disabled={readOnly || c.busy}
            onCompose={c.setDraft}
          />
        ))}
        <AgentRunStatus
          run={turn.run}
          activityInFeed={records.length > 0}
          error={turn.run.errorCode ? apiErrorMessage(turn.run.errorCode) : undefined}
          actions={
            failed || uncertain ? (
              uncertain ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={c.busy}
                  onClick={() => void c.refresh()}
                >
                  <Clock3 className="size-3.5" />
                  核对状态
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={readOnly || c.busy || c.running || c.unknownAdmission || c.uncertain}
                  onClick={() => void c.submit(false, turn)}
                >
                  重试
                </Button>
              )
            ) : undefined
          }
        />
        {turn.legacy && turn.run.status === 'succeeded' && (
          <p className="text-soft">场景结果已准备。</p>
        )}
        {issue && (
          <Alert className="space-y-2">
            <p className="text-warning">{issue.message}</p>
            {issue.kind === 'save' && (
              <Button
                variant="secondary"
                size="sm"
                disabled={readOnly || c.busy}
                onClick={() => void c.retrySave()}
              >
                重试保存
              </Button>
            )}
            {issue.kind === 'output' && (
              <Button
                variant="secondary"
                size="sm"
                disabled={readOnly || c.busy}
                onClick={c.retryOutputs}
              >
                重试输出
              </Button>
            )}
          </Alert>
        )}
        {turn.resultReady && turn.run.status === 'succeeded' && (
          <div className="flex flex-wrap items-center gap-2">
            {applied ? (
              <span role="status" className="flex items-center gap-2 text-soft">
                {saved ? <Check className="size-3.5" /> : <Clock3 className="size-3.5" />}
                {saved ? '场景已更新' : '场景待保存'}
              </span>
            ) : dismissed ? (
              <span className="text-soft">已保留当前场景</span>
            ) : (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={readOnly || c.busy}
                  onClick={() => void c.inspect(turn)}
                >
                  处理结果
                </Button>
                {c.request?.requestId === turn.run.requestId && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={readOnly || c.busy || c.running}
                    onClick={() => void c.keepCurrent(turn)}
                  >
                    保留当前
                  </Button>
                )}
              </>
            )}
          </div>
        )}
        {applied && c.request?.outputs?.length ? (
          <div role="status" className="flex items-center gap-2 text-soft">
            {c.request.outputs.some((output) => output.status === 'pending') ? (
              <>
                <Spinner aria-hidden />
                输出中…
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={readOnly || c.busy}
                  onClick={() => void c.dismissOutputs()}
                >
                  取消输出
                </Button>
              </>
            ) : (
              <>
                <Check className="size-3.5" />
                {!c.saveConfirmed
                  ? '输出待保存'
                  : c.request.outputs.some((output) => output.status === 'dismissed')
                    ? '输出已取消'
                    : '输出已保存'}
              </>
            )}
          </div>
        ) : null}
      </div>
    </article>
  )
}
