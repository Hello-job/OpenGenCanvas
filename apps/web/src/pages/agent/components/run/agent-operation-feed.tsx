import { CanvasReadActivity } from '@/pages/agent/components/run/canvas-read-activity'
import { useContext } from 'react'
import { ButtonLink } from '@openmera/ui/components/ui/beui/button/base'
import { CanvasAgentBridgeContext } from '@/pages/agent/components/canvas/canvas-agent-bridge-context'
import { MediaRequestCard } from '@/pages/agent/components/media/media-request-card'
import { ToolChips } from '@/components/ui/beautiful-ui/tool-chips'
import { stepTitle } from '@/pages/agent/utils/presentation'
import { toolSummary } from '@/pages/agent/utils/timeline'
import { AgentMarkdown } from '@/pages/agent/components/conversation/agent-markdown'
import { EditorContext } from '@/pages/canvas/components/context'
import {
  operationPending,
  operationCategory,
  operationFailed,
  operationSummary,
  operationTargets,
  mediaSummary,
} from '@/pages/agent/utils/operation-presentation'
import { useAgentCanvasReferences } from '@/pages/agent/hooks/use-agent-canvas-references'
import type { AgentFeedRecord } from '@/pages/agent/utils/feed'

export function AgentOperationFeed({
  items,
  live = false,
  userId,
  stale,
}: {
  items: AgentFeedRecord[]
  live?: boolean
  userId: string
  stale: boolean
}) {
  const bridge = useContext(CanvasAgentBridgeContext)
  const { references, onFocusNode } = useAgentCanvasReferences()
  const editor = useContext(EditorContext)
  const latest = items.at(-1)
  return (
    <div className="min-w-0">
      {items.map((item) => {
        if (item.step.name === 'canvas_get_state')
          return <CanvasReadActivity key={item.id} item={item} live={live} />
        const targets = operationTargets(item).filter((target) =>
          references.some((ref) => ref.nodeId === target.id),
        )
        const nodeLinks = onFocusNode && targets.length > 0 && (
          <AgentMarkdown nodes={editor?.document.getState().nodes} onFocusNode={onFocusNode}>
            {targets.map((target) => `@[node: ${target.id}]`).join(' ')}
          </AgentMarkdown>
        )
        const createdText =
          item.operation?.status === 'applied' &&
          item.operation.batch.nodes.create.some(
            (node) => node.type === 'text' && targets.some((target) => target.id === node.id),
          )
        return (
          <div key={item.id}>
            <ToolChips
              steps={[
                {
                  id: item.id,
                  icon:
                    operationCategory(item) === 'read'
                      ? 'read'
                      : operationCategory(item) === 'other'
                        ? 'run'
                        : 'write',
                  label: item.skillReadSteps ? '读取技能' : stepTitle(item.step),
                  chip: item.skillReadSteps
                    ? ''
                    : (item.media ? bridge?.mediaIssues?.[item.media.id] : undefined) ||
                      operationSummary(item),
                  defaultOpen: false,
                  pending: live && operationPending(item),
                  failed:
                    operationFailed(item) || !!(item.media && bridge?.mediaIssues?.[item.media.id]),
                  detail: item.skillReadSteps?.map((step) => ({
                    text: toolSummary(step) || '读取中',
                  })) ?? [
                    ...(item.step.result?.details?.issues?.map((issue) => ({
                      text: `${issue.path || '/'} · ${issue.message}`,
                    })) ?? []),
                    ...(item.step.result?.details?.recoveryHint
                      ? [{ text: item.step.result.details.recoveryHint }]
                      : []),
                  ],
                  content: createdText ? undefined : nodeLinks,
                },
              ]}
            />
            {createdText && nodeLinks}
          </div>
        )
      })}
      {items
        .filter((item) => item.media && bridge?.mediaIssues?.[item.media.id])
        .map((item) => (
          <MediaRequestCard
            key={item.id}
            request={item.media!}
            preparation={item.operation}
            userId={userId}
            stale={stale}
          />
        ))}
      {!bridge && latest?.media?.canvasId && operationPending(latest) && (
        <ButtonLink
          variant="ghost"
          size="sm"
          className="px-0"
          href={`/canvas/${latest.media.canvasId}`}
        >
          打开画布继续保存
        </ButtonLink>
      )}
    </div>
  )
}

/** Public tool receipts only; never render raw arguments, credentials or model checkpoints. */
export function AgentOperationDetails({ item }: { item: AgentFeedRecord }) {
  const { references, onFocusNode } = useAgentCanvasReferences()
  const editor = useContext(EditorContext)
  const targets = operationTargets(item).filter((target) =>
    references.some((ref) => ref.nodeId === target.id),
  )
  const media = item.mediaBatch ?? (item.media ? [item.media] : [])
  const lines = item.skillReadSteps
    ? item.skillReadSteps.map(toolSummary)
    : media.length
      ? media.map((request, index) => `${index + 1}. ${mediaSummary(request, item.operation)}`)
      : [
          item.question
            ? item.question.questions.map((question) => question.title).join(' · ')
            : operationSummary(item),
        ]
  const issues = item.step.result?.details?.issues ?? []
  return (
    <div className="space-y-1 text-sm text-soft">
      {lines.filter(Boolean).map((line, index) => (
        <p key={index} className="wrap-anywhere">
          {line}
        </p>
      ))}
      {issues.map((issue, index) => (
        <p key={index} className="wrap-anywhere">
          {issue.path || '/'} · {issue.message}
        </p>
      ))}
      {item.step.result?.details?.recoveryHint && <p>{item.step.result.details.recoveryHint}</p>}
      {targets.length > 0 && (
        <AgentMarkdown nodes={editor?.document.getState().nodes} onFocusNode={onFocusNode}>
          {targets.map((target) => `@[node: ${target.id}]`).join(' ')}
        </AgentMarkdown>
      )}
    </div>
  )
}
