import { timelineToolName } from '@/pages/agent/utils/tool-names'
import { CrewRecord } from '@/pages/agent/components/run/crew-record'
import { AgentActivityGroup } from '@/pages/agent/components/run/agent-activity-group'
import { AgentDelegationCard } from '@/pages/agent/components/run/agent-delegation-card'
import { MediaBatchCard } from '@/pages/agent/components/media/media-batch-card'
import { ThinkingState } from '@/components/ui/beautiful-ui/thinking-state'
import { AgentUserMessage } from '@/pages/agent/components/conversation/agent-user-message'
import { useAgentCanvasReferences } from '@/pages/agent/hooks/use-agent-canvas-references'
import {
  agentRunActive,
  agentRunNeedsAttention,
  publicText,
  stepTitle,
} from '@/pages/agent/utils/presentation'
import { operationPending } from '@/pages/agent/utils/operation-presentation'
import { RunActivityList } from '@/pages/agent/components/run/run-activity-list'
import { RecoveredToolHistory } from '@/pages/agent/components/run/recovered-tool-history'
import { recoveredToolSteps } from '@/pages/agent/utils/tool-recovery'
import { agentFeed } from '@/pages/agent/utils/feed'
import { RunExecution } from '@/pages/agent/components/run/run-execution'
import { ArtifactCard } from '@/pages/agent/components/conversation/artifact-card'
import { RequestBodyContent } from '@/pages/agent/components/conversation/request-body-content'
import { AgentResponse } from '@/pages/agent/components/conversation/agent-response'
import { QuestionCard } from '@/pages/agent/components/interaction/question-card'
import { MediaRequestCard } from '@/pages/agent/components/media/media-request-card'
import { CanvasOperationCard } from '@/pages/agent/components/run/canvas-operation-card'
import { ContextCompactionStatus } from './context-compaction-status'
import { ContextLimitCard } from './context-limit-card'
import type {
  AgentRunDetail,
  AgentMediaRequest,
  AgentCanvasOperation,
} from '@opengencanvas/client/types/agent'

function runStatusWaitingOnMember(detail: AgentRunDetail) {
  return (
    detail.run.status === 'waiting_external' &&
    detail.run.waitingReason === 'delegation' &&
    detail.delegations?.some((m) => agentRunActive(m.run))
  )
}

export function RunContent({
  detail,
  userId,
  disabled,
  onRevise,
  onReload,
  onContinue,
  onResend,
  onCompose,
  media = [],
  operations = [],
  stale = false,
  pinnedQuestionId,
  pinnedMediaStepId,
  imageUrl,
}: {
  detail: AgentRunDetail
  userId: string
  disabled: boolean
  onRevise: (id: string) => void
  onReload: () => void
  onContinue: () => void
  onResend?: () => void
  onCompose: (text: string) => void
  media?: AgentMediaRequest[]
  operations?: AgentCanvasOperation[]
  stale?: boolean
  pinnedMediaStepId?: number
  pinnedQuestionId?: string
  imageUrl?: (assetId: string) => string | undefined
}) {
  const { nodes, onFocusNode } = useAgentCanvasReferences()
  const segments = agentFeed(detail, media, operations, pinnedQuestionId)
  const uncertainResult = media.some((request) => request.generation?.status === 'uncertain')
  const runError = detail.run.errorCode
  const contextLimitInTurn =
    runError === 'agent_context_limit' &&
    detail.run.recoveryAction === 'new_run' &&
    !uncertainResult
  const mediaErrorStatus =
    uncertainResult &&
    (!runError || runError === 'agent_stopped' || runError === 'media_generation_uncertain')
      ? 'uncertain'
      : runError === 'media_generation_failed'
        ? 'failed'
        : undefined
  const mediaErrorInCard =
    !!mediaErrorStatus &&
    segments.some(
      (segment) =>
        segment.kind === 'message' &&
        segment.item.step.id !== pinnedMediaStepId &&
        (segment.item.mediaBatch ?? (segment.item.media ? [segment.item.media] : [])).some(
          (request) => request.generation?.status === mediaErrorStatus,
        ),
    )
  const localReply =
    detail.steps.length === 0
      ? detail.messages.find((message) => message.role === 'assistant')
      : null
  const last = segments.at(-1)
  const active = agentRunActive(detail.run)
  const operationLive =
    !detail.run.stopRequested &&
    ((active && ['tool', 'finished'].includes(detail.run.phase)) ||
      detail.run.status === 'waiting_external')
  const activityInFeed =
    runStatusWaitingOnMember(detail) ||
    (operationLive && last?.kind === 'operations' && last.items.some(operationPending)) ||
    (last?.kind === 'reasoning' && last.items.some((item) => item.streaming)) ||
    (last?.kind === 'message' &&
      last.item.step.name === 'context_compaction' &&
      last.item.step.outcome === 'pending') ||
    (last?.kind === 'message' && !!(last.item.media || last.item.mediaBatch))
  const issueBelowRequest =
    agentRunNeedsAttention(detail.run) ||
    uncertainResult ||
    detail.run.recoveryAction === 'check_result'
  const execution = !mediaErrorInCard && !contextLimitInTurn && (
    <RunExecution
      detail={detail}
      disabled={disabled}
      onReload={onReload}
      onContinue={onContinue}
      onResend={!stale ? onResend : undefined}
      activityInFeed={!!activityInFeed || !!pinnedQuestionId || !!pinnedMediaStepId}
      uncertainResult={uncertainResult}
    />
  )
  return (
    <section
      className="group/turn space-y-2 py-4 first:pt-1"
      data-slot="message-turn"
      aria-label={`第 ${detail.run.turn} 轮`}
    >
      {detail.messages
        .filter((message) => message.role === 'user')
        .map((message) => (
          <AgentUserMessage
            key={message.id}
            id={String(message.id)}
            text={publicText(message.content)}
          >
            <RequestBodyContent
              content={message.content}
              text={publicText(message.content)}
              imageUrl={imageUrl}
            />
          </AgentUserMessage>
        ))}
      {contextLimitInTurn && (
        <ContextLimitCard disabled={disabled} onReload={onReload} onContinue={onContinue} />
      )}
      {issueBelowRequest && execution}
      {localReply && (
        <AgentResponse
          text={publicText(localReply.content)}
          streaming={false}
          followUps={false}
          disabled={disabled || stale}
          onCompose={onCompose}
        />
      )}
      {segments.map((segment) => {
        if (segment.kind === 'reasoning')
          return (
            <ThinkingState
              key={segment.key}
              working={segment.items.some((item) => item.streaming)}
              active="思考过程"
              rows={segment.items.map((item) => ({ id: item.id, primary: item.text }))}
            />
          )
        if (segment.kind === 'operations')
          return (
            <AgentActivityGroup key={segment.key} items={segment.items}>
              <RunActivityList
                items={segment.items}
                live={operationLive && !stale}
                userId={userId}
                stale={stale}
              />
            </AgentActivityGroup>
          )
        const item = segment.item
        if (item.step.name === 'context_compaction')
          return (
            <ContextCompactionStatus
              key={item.id}
              step={item.step}
              cancelled={detail.run.status === 'cancelled'}
            />
          )
        if (item.delegation)
          return (
            <AgentDelegationCard
              key={item.id}
              delegation={item.delegation}
              userId={userId}
              stale={stale}
            />
          )
        const step = item.step
        if ((item.media || item.mediaBatch) && step.id === pinnedMediaStepId) return null
        if (item.text)
          return (
            <AgentResponse
              key={item.id}
              streaming={detail.run.status === 'running' && step.outcome === 'pending'}
              text={item.text}
              followUps={segment === last && detail.run.status === 'succeeded'}
              disabled={disabled || stale || uncertainResult}
              onCompose={onCompose}
              nodes={nodes}
              onFocusNode={onFocusNode}
              incomplete={step.outcome === 'uncertain'}
            />
          )
        if (item.question)
          return (
            <QuestionCard key={item.id} interaction={item.question} userId={userId} stale={stale} />
          )
        if (item.mediaBatch)
          return (
            <MediaBatchCard
              key={item.id}
              requests={item.mediaBatch}
              userId={userId}
              stale={stale}
              preparation={item.operation}
              onReload={onReload}
            />
          )
        if (item.media)
          return (
            <MediaRequestCard
              key={item.id}
              request={item.media}
              userId={userId}
              stale={stale}
              preparation={item.operation}
              onReload={onReload}
            />
          )
        if (item.operation)
          return (
            <CanvasOperationCard
              key={item.id}
              operation={item.operation}
              stale={stale}
              title={stepTitle(step)}
              arrangement={timelineToolName(step.name) === 'ogc_arrange_canvas'}
            />
          )
        if (item.artifactId)
          return (
            <ArtifactCard
              key={item.id}
              id={item.artifactId}
              userId={userId}
              disabled={disabled}
              onRevise={onRevise}
            />
          )
        return null
      })}
      <CrewRecord detail={detail} media={media} operations={operations} stale={stale} />
      <RecoveredToolHistory steps={recoveredToolSteps(detail)} />
      {!issueBelowRequest && execution}
    </section>
  )
}
